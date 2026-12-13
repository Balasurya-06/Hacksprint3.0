"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { SPONSORS, logoBox, type Sponsor } from "@/lib/sponsors";

/* Personal, verified final-round entry pass: a landscape ticket (1800 × 820 PNG)
   with a tear-off check-in stub and a rail of every sponsor's logo.
   The QR holds only the random pass code; the gate scanner looks it up
   on the server, so a copied or edited image can't create a valid pass. */

export type PassData = {
  code: string;
  name: string;
  email: string;
  college: string;
  is_leader: boolean;
  team_code: string;
  team_name: string;
  issued_at: string;
};

const W = 1800;
const H = 820;
const TOP = 708; // ticket art above, sponsor rail below
const XS = 1230; // perforation: main body | check-in stub
const CUT = 30; // chamfered corners
const NOTCH = 26; // half-circle notches at the perforation

const RED = "#e5191f";
const RED_HOT = "#ff3b30";
const RED_SOFT = "#ff7a70";
const BONE = "#f4eee4";
const INK = "#0b0b0d";
const UNSTOP_BLUE = "#1C4980";

type Fonts = { display: string; mono: string; body: string };
type Assets = { logo: HTMLImageElement | null; sponsors: Map<string, HTMLImageElement> };

const FALLBACK_FONTS: Fonts = {
  display: "Anton, Impact, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, monospace",
  body: "Inter, system-ui, sans-serif",
};

/* next/font may hash family names, so read the real stacks from the CSS variables. */
function resolveFonts(): Fonts {
  const css = getComputedStyle(document.body);
  const pick = (v: string, fallback: string) => {
    const fam = css.getPropertyValue(v).trim();
    return fam ? `${fam}, ${fallback}` : fallback;
  };
  return {
    display: pick("--font-anton", FALLBACK_FONTS.display),
    mono: pick("--font-jetbrains", FALLBACK_FONTS.mono),
    body: pick("--font-inter", FALLBACK_FONTS.body),
  };
}

function track(ctx: CanvasRenderingContext2D, px: number) {
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number, start: number, min: number, family: string, weight = "") {
  let size = start;
  do {
    ctx.font = `${weight} ${size}px ${family}`.trim();
    if (ctx.measureText(text).width <= maxW) break;
    size -= 2;
  } while (size > min);
  return size;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, "…");
  }
  return lines;
}

function ticketPath(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  ctx.moveTo(CUT, 0);
  ctx.lineTo(XS - NOTCH, 0);
  ctx.arc(XS, 0, NOTCH, Math.PI, 0, true);
  ctx.lineTo(W - CUT, 0);
  ctx.lineTo(W, CUT);
  ctx.lineTo(W, H - CUT);
  ctx.lineTo(W - CUT, H);
  ctx.lineTo(CUT, H);
  ctx.lineTo(0, H - CUT);
  ctx.lineTo(0, CUT);
  ctx.closePath();
}

function chamferRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

/* Comic halftone: dots shrink with distance from the origin corner. */
function halftone(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, ox: number, oy: number, step: number, maxR: number, color: string) {
  const maxD = Math.hypot(w, h);
  ctx.fillStyle = color;
  for (let y = y0; y <= y0 + h; y += step) {
    for (let x = x0 + ((y / step) % 2 ? step / 2 : 0); x <= x0 + w; x += step) {
      const r = maxR * (1 - Math.hypot(x - ox, y - oy) / maxD);
      if (r <= 0.4) continue;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBody(ctx: CanvasRenderingContext2D, f: Fonts) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, XS, TOP);
  ctx.clip();

  // Base: near-black crimson deepening into red toward the stub
  const bg = ctx.createLinearGradient(0, 0, XS, TOP);
  bg.addColorStop(0, "#120203");
  bg.addColorStop(0.5, "#40040a");
  bg.addColorStop(1, "#9a0a10");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, XS, TOP);

  const glow = ctx.createRadialGradient(XS - 120, 40, 0, XS - 120, 40, 760);
  glow.addColorStop(0, "rgba(255,59,48,0.55)");
  glow.addColorStop(1, "rgba(255,59,48,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, XS, TOP);

  // Speed stripes
  ctx.fillStyle = "rgba(255,255,255,0.03)";
  for (let i = 0; i < 9; i++) {
    const x = 120 + i * 120;
    poly(ctx, [[x, 0], [x + 46, 0], [x - 214, TOP], [x - 260, TOP]]);
    ctx.fill();
  }

  // Halftone, bottom-left
  halftone(ctx, 0, 420, 520, TOP - 420, 0, TOP, 16, 4.2, "rgba(255,255,255,0.08)");

  // Outlined watermark
  ctx.save();
  ctx.font = `560px ${f.display}`;
  ctx.textAlign = "left";
  ctx.strokeStyle = "rgba(255,255,255,0.055)";
  ctx.lineWidth = 3;
  ctx.strokeText("3.0", 330, 640);
  ctx.restore();

  // Angular shards
  ctx.fillStyle = "rgba(255,122,112,0.28)";
  poly(ctx, [[1090, 0], [XS, 0], [XS, 150]]);
  ctx.fill();

  const hot = ctx.createLinearGradient(800, TOP, XS, 60);
  hot.addColorStop(0, RED);
  hot.addColorStop(1, RED_HOT);
  ctx.fillStyle = hot;
  poly(ctx, [[700, TOP], [985, 150], [1045, 360], [XS, 60], [XS, TOP]]);
  ctx.fill();

  ctx.fillStyle = INK;
  poly(ctx, [[860, TOP], [1040, 400], [1085, 520], [XS, 300], [XS, TOP]]);
  ctx.fill();

  ctx.strokeStyle = BONE;
  ctx.lineWidth = 5;
  ctx.lineJoin = "miter";
  poly(ctx, [[640, TOP], [975, 105], [1035, 300], [XS, -10]]);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255,122,112,0.7)";
  ctx.lineWidth = 2;
  poly(ctx, [[930, TOP], [1060, 470], [1100, 575], [XS, 400]]);
  ctx.stroke();

  ctx.fillStyle = BONE;
  poly(ctx, [[1150, 560], [1210, 470], [1180, 590]]);
  ctx.fill();

  // Shade the info row so text stays crisp over the shards
  const shade = ctx.createLinearGradient(0, 470, 0, TOP);
  shade.addColorStop(0, "rgba(5,5,6,0)");
  shade.addColorStop(1, "rgba(5,5,6,0.7)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 470, XS, TOP - 470);

  // Inner frame
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  chamferRect(ctx, 18, 18, XS - 18 - 34, TOP - 36, 18);
  ctx.stroke();

  ctx.restore();
}

function drawStub(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(XS, 0, W - XS, TOP);
  ctx.clip();
  const paper = ctx.createLinearGradient(XS, 0, W, TOP);
  paper.addColorStop(0, "#f7f2ea");
  paper.addColorStop(1, "#ece4d6");
  ctx.fillStyle = paper;
  ctx.fillRect(XS, 0, W - XS, TOP);
  halftone(ctx, W - 170, 0, 170, 150, W, 0, 14, 3.6, "rgba(229,25,31,0.16)");
  ctx.restore();
}

/* Recolour a single-colour transparent logo (canvas filters aren't in every browser). */
function tinted(img: HTMLImageElement, color: string, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * 2);
  c.height = Math.ceil(h * 2);
  const x = c.getContext("2d")!;
  x.drawImage(img, 0, 0, c.width, c.height);
  x.globalCompositeOperation = "source-in";
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

/* Every sponsor, optically sized and evenly spaced, no labels. */
function drawSponsorRail(ctx: CanvasRenderingContext2D, imgs: Map<string, HTMLImageElement>) {
  ctx.save();
  ticketPath(ctx);
  ctx.clip();
  const rail = ctx.createLinearGradient(0, TOP, 0, H);
  rail.addColorStop(0, "#f7f2ea");
  rail.addColorStop(1, "#ece4d6");
  ctx.fillStyle = rail;
  ctx.fillRect(0, TOP, W, H - TOP);
  ctx.fillStyle = RED;
  ctx.fillRect(0, TOP, W, 6);

  const items = SPONSORS.map((s) => ({ s, img: imgs.get(s.name), ...logoBox(s, 5200, 56, 200) }));
  const pad = 70;
  const total = items.reduce((n, i) => n + i.w, 0);
  const gap = (W - pad * 2 - total) / (items.length - 1);
  const midY = TOP + 6 + (H - TOP - 6) / 2;
  let x = pad;
  for (const { s, img, w, h } of items) {
    const y = Math.round(midY - h / 2);
    if (img) drawLogo(ctx, s, img, x, y, w, h);
    x += w + gap;
  }
  ctx.restore();
}

/* Make a logo's own off-white box transparent, so it sits on the rail. */
function knockoutWhite(img: HTMLImageElement, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * 2);
  c.height = Math.ceil(h * 2);
  const x = c.getContext("2d")!;
  x.drawImage(img, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    const m = Math.min(px[i], px[i + 1], px[i + 2]);
    if (m > 226) px[i + 3] = Math.round(px[i + 3] * Math.max(0, (246 - m) / 20));
  }
  x.putImageData(d, 0, 0);
  return c;
}

function drawLogo(ctx: CanvasRenderingContext2D, s: Sponsor, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const src = s.tint ? tinted(img, s.tint, w, h) : s.multiply ? knockoutWhite(img, w, h) : img;
  ctx.drawImage(src, x, y, w, h);
}

function draw(ctx: CanvasRenderingContext2D, p: PassData, a: Assets, f: Fonts) {
  ctx.clearRect(0, 0, W, H);

  ctx.save();
  ticketPath(ctx);
  ctx.clip();
  drawBody(ctx, f);
  drawStub(ctx);
  ctx.restore();
  drawSponsorRail(ctx, a.sponsors);

  // Perforation: punch real holes through the ticket
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  for (let y = NOTCH + 20; y < TOP - 12; y += 21) {
    ctx.beginPath();
    ctx.arc(XS, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  /* ── Main body content ─────────────────────────────── */
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const L = 64;

  const logoH = 104;
  let headX = L;
  if (a.logo) {
    const lw = (a.logo.naturalWidth / a.logo.naturalHeight) * logoH;
    ctx.drawImage(a.logo, L, 46, lw, logoH);
    headX = L + lw + 32;
  }
  // "FINAL ROUND" pill
  ctx.font = `800 18px ${f.mono}`;
  track(ctx, 4);
  const pill = "FINAL ROUND";
  const pw = ctx.measureText(pill).width + 34;
  ctx.fillStyle = RED;
  chamferRect(ctx, headX, 60, pw, 38, 8);
  ctx.fill();
  ctx.fillStyle = BONE;
  ctx.fillText(pill, headX + 17, 86);
  ctx.font = `700 17px ${f.mono}`;
  ctx.fillStyle = "rgba(244,238,228,0.62)";
  ctx.fillText("OFFICIAL ENTRY PASS · 2027", headX, 134);
  track(ctx, 0);

  // Verified stamp
  ctx.save();
  ctx.translate(1095, 112);
  ctx.rotate(-0.16);
  ctx.fillStyle = "rgba(11,11,13,0.6)";
  chamferRect(ctx, -112, -34, 224, 68, 10);
  ctx.fill();
  ctx.strokeStyle = BONE;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = "#4ade80";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-84, 0);
  ctx.lineTo(-73, 12);
  ctx.lineTo(-52, -12);
  ctx.stroke();
  ctx.fillStyle = BONE;
  ctx.font = `34px ${f.display}`;
  track(ctx, 3);
  ctx.textAlign = "left";
  ctx.fillText("VERIFIED", -36, 13);
  track(ctx, 0);
  ctx.restore();

  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(L, 192);
  ctx.lineTo(860, 192);
  ctx.stroke();

  // Role + name + college
  ctx.fillStyle = RED_HOT;
  ctx.fillRect(L, 247, 22, 6);
  ctx.font = `700 19px ${f.mono}`;
  track(ctx, 4);
  ctx.fillStyle = "rgba(244,238,228,0.66)";
  ctx.fillText(p.is_leader ? "PARTICIPANT — TEAM LEAD" : "PARTICIPANT", L + 36, 257);
  track(ctx, 0);

  const nameText = p.name.toUpperCase();
  fit(ctx, nameText, 780, 128, 56, f.display);
  ctx.fillStyle = BONE;
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 18;
  ctx.fillText(nameText, L - 4, 372);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;

  ctx.font = `500 28px ${f.body}`;
  ctx.fillStyle = "rgba(244,238,228,0.74)";
  const collegeLines = p.college ? wrapLines(ctx, p.college, 760, 2) : [];
  collegeLines.forEach((l, i) => ctx.fillText(l, L, 426 + i * 36));

  // Info row
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.beginPath();
  ctx.moveTo(L, 548);
  ctx.lineTo(XS - 64, 548);
  ctx.stroke();

  const cells: { label: string; value: string; x: number; w: number; mono?: boolean }[] = [
    { label: "TEAM", value: p.team_name, x: L, w: 400 },
    { label: "TEAM CODE", value: p.team_code, x: 500, w: 220, mono: true },
    { label: "DATES", value: "FEB 5–6, 2027", x: 750, w: 200 },
    { label: "VENUE", value: "KAHE, Coimbatore", x: 975, w: 190 },
  ];
  cells.forEach((c, i) => {
    if (i) {
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.beginPath();
      ctx.moveTo(c.x - 22, 568);
      ctx.lineTo(c.x - 22, 640);
      ctx.stroke();
    }
    ctx.font = `700 15px ${f.mono}`;
    track(ctx, 3);
    ctx.fillStyle = "rgba(244,238,228,0.5)";
    ctx.fillText(c.label, c.x, 588);
    track(ctx, c.mono ? 2 : 0);
    ctx.fillStyle = c.mono ? RED_SOFT : BONE;
    fit(ctx, c.value, c.w, 30, 16, c.mono ? f.mono : f.body, "800");
    ctx.fillText(c.value, c.x, 630);
    track(ctx, 0);
  });

  ctx.font = `600 14px ${f.mono}`;
  track(ctx, 2);
  ctx.fillStyle = "rgba(244,238,228,0.45)";
  ctx.fillText("PERSONAL & NON-TRANSFERABLE · SINGLE ENTRY · CARRY COLLEGE ID", L, 684);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(244,238,228,0.7)";
  ctx.fillText("HACKSPRINT.TECH", XS - 64, 684);
  track(ctx, 0);

  /* ── Check-in stub ─────────────────────────────────── */
  const cx = XS + (W - XS) / 2;
  ctx.textAlign = "center";
  ctx.font = `52px ${f.display}`;
  track(ctx, 2);
  ctx.fillStyle = INK;
  ctx.fillText("SCAN TO", cx, 96);
  ctx.fillStyle = RED;
  ctx.fillText("CHECK IN", cx, 152);
  track(ctx, 0);

  // QR
  const qr = qrcode(0, "M");
  qr.addData(p.code);
  qr.make();
  const count = qr.getModuleCount();
  const box = 384;
  const bx = cx - box / 2;
  const by = 186;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(bx, by, box, box, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(11,11,13,0.08)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const cell = Math.floor((box - 44) / count);
  const qs = cell * count;
  const qx = Math.round(cx - qs / 2);
  const qy = Math.round(by + (box - qs) / 2);
  ctx.fillStyle = INK;
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) ctx.fillRect(qx + c * cell, qy + r * cell, cell, cell);
    }
  }

  // Scan-frame brackets
  ctx.strokeStyle = RED;
  ctx.lineWidth = 5;
  ctx.lineCap = "square";
  const o = 12, arm = 34;
  const corners: [number, number, number, number][] = [
    [bx - o, by - o, 1, 1],
    [bx + box + o, by - o, -1, 1],
    [bx - o, by + box + o, 1, -1],
    [bx + box + o, by + box + o, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x, y + dy * arm);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx * arm, y);
    ctx.stroke();
  }

  ctx.font = `800 30px ${f.mono}`;
  track(ctx, 6);
  ctx.fillStyle = INK;
  ctx.fillText(p.code, cx + 3, 642);
  track(ctx, 0);
}

/* The SVG has only a viewBox, which some browsers can't size for canvas:
   give it explicit dimensions and keep Unstop's brand blue. */
async function loadUnstop(): Promise<HTMLImageElement> {
  const text = await (await fetch("/Sponsor/unstop.svg")).text();
  const svg = text
    .replace(/<svg\b/, '<svg width="2000" height="796"')
    .replace(/fill:#[0-9a-f]{3,6}/gi, `fill:${UNSTOP_BLUE}`);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/* Crisp, large QR for the gate scanner (shown full-screen on the phone). */
function QrSvg({ value }: { value: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let path = "";
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c + 4},${r + 4}h1v1h-1z`;
    return { d: path, n: count + 8 };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" className="ops-pass-qr" role="img" aria-label={`Check-in QR code ${value}`}>
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill={INK} />
    </svg>
  );
}

export default function EntryPass({ data }: { data: PassData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [assets, setAssets] = useState<Assets>({ logo: null, sponsors: new Map() });
  const [fonts, setFonts] = useState<Fonts | null>(null);
  const [showQr, setShowQr] = useState(false);

  useEffect(() => {
    let alive = true;
    loadImage("/3.0.png").then((logo) => alive && setAssets((s) => ({ ...s, logo }))).catch(() => undefined);
    for (const sp of SPONSORS) {
      (sp.src.endsWith("unstop.svg") ? loadUnstop() : loadImage(sp.src))
        .then((img) => alive && setAssets((s) => ({ ...s, sponsors: new Map(s.sponsors).set(sp.name, img) })))
        .catch(() => undefined);
    }
    const f = resolveFonts();
    Promise.all([document.fonts.load(`64px ${f.display}`), document.fonts.load(`800 28px ${f.mono}`), document.fonts.load(`800 28px ${f.body}`), document.fonts.load(`500 28px ${f.body}`)])
      .catch(() => undefined)
      .finally(() => alive && setFonts(f));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) draw(ctx, data, assets, fonts ?? FALLBACK_FONTS);
  }, [data, assets, fonts]);

  useEffect(() => {
    if (!showQr) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setShowQr(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showQr]);

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `HackSprint3-EntryPass-${data.name.replace(/[^A-Za-z0-9]+/g, "-")}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, "image/png");
  };

  return (
    <div className="ops-form">
      <canvas ref={canvasRef} width={W} height={H} className="ops-pass-canvas" aria-label={`Entry pass for ${data.name}, code ${data.code}`} />
      <div className="ops-actions" style={{ justifyContent: "center" }}>
        <button className="ops-btn ops-btn--primary" onClick={() => setShowQr(true)}>
          Show check-in QR
        </button>
        <button className="ops-btn" onClick={download}>
          Download pass (PNG)
        </button>
      </div>
      <p className="ops-small" style={{ textAlign: "center" }}>
        At the gate, tap <b>Show check-in QR</b> and turn your screen brightness up. Don&apos;t share your pass: it works only once.
      </p>

      {showQr && (
        <div className="ops-pass-overlay" role="dialog" aria-modal="true" aria-label="Check-in QR code" onClick={() => setShowQr(false)}>
          <div className="ops-pass-overlay__card" onClick={(e) => e.stopPropagation()}>
            <span className="ops-pass-overlay__eyebrow">HackSprint 3.0 · Final round</span>
            <strong className="ops-pass-overlay__title">Scan to check in</strong>
            <QrSvg value={data.code} />
            <span className="ops-pass-overlay__code">{data.code}</span>
            <span className="ops-pass-overlay__name">
              {data.name} · {data.team_code}
            </span>
            <button className="ops-btn ops-btn--block" onClick={() => setShowQr(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
