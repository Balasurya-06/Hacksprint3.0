import qrcode from "qrcode-generator";
import { SPONSORS, TIER_LABEL, type Tier } from "./sponsors";

/* Participation certificate: A4 landscape, drawn on a canvas so the preview and the
   downloaded image are the same. The QR opens the public page that confirms it. */

export type CertificateData = { code: string; name: string; college: string; team_name: string; issued_at: string; round: "first" | "final" };

export const CERT_W = 2000;
export const CERT_H = 1414;
const SITE = "https://www.hacksprint.tech";
const INK = "#102c42";
const RED = "#006c69";
const SOFT = "#435969";

/* Sponsors printed on every certificate, with the plate colour each logo file is made for. */
const CERT_SPONSORS: { tier: Tier; label: string; plate: string }[] = [
  { tier: "diamond", label: "Diamond Sponsor", plate: "#070d1a" },
  { tier: "platinum", label: "Platinum Sponsor", plate: "#fff" },
  { tier: "organizer", label: TIER_LABEL.organizer, plate: INK },
];

const ROUND_TEXT: Record<CertificateData["round"], [string, string]> = {
  final: [
    "took part in the final round of HackSprint 3.0, a 36-hour national-level hackathon",
    "held on 5–6 February 2027 at Karpagam Academy of Higher Education, Coimbatore.",
  ],
  first: [
    "took part in the first round (idea submission) of HackSprint 3.0, a national-level hackathon",
    "organised by Karpagam Academy of Higher Education, Coimbatore, in November–December 2026.",
  ],
};

function cssFont(variable: string, fallback: string) {
  const name = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return name ? `${name}, ${fallback}` : fallback;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // a missing logo must not cost anyone their certificate
    img.src = src;
  });
}

async function drawFirstRound(ctx: CanvasRenderingContext2D, c: CertificateData) {
  const body = cssFont("--font-inter", "Arial, sans-serif");
  const mono = cssFont("--font-jetbrains", "monospace");
  const red = "#be1628";
  const ink = "#33191e";
  const paths = ["Sponsor/kahe-certificate", "Sponsor/meta-certificate", "3.0", "Sponsor/vygron", "Sponsor/cyberwave", "Sponsor/vimani"];
  const [logos] = await Promise.all([
    Promise.all(paths.map((path) => loadImage(`/${path}.png`))),
    document.fonts.load(`800 100px ${body}`),
    document.fonts.load("128px Allura", c.name),
    document.fonts.load(`500 36px ${body}`),
    document.fonts.load(`700 26px ${mono}`),
  ]);
  if (logos.some((img) => !img)) throw new Error("Certificate logo unavailable");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, CERT_W, CERT_H);

  // Fixed coordinates keep the printed network identical on every download.
  function network(x: number, y: number, rows: number, step: number) {
    const nodes = Array.from({ length: rows * 3 }, (_, i) => ({
      x: x + (i % 3) * 108 + Math.sin(i * 7) * 42,
      y: y + Math.floor(i / 3) * step + Math.cos(i * 5) * 48,
    }));
    ctx.strokeStyle = "#dcd4d5";
    ctx.lineWidth = 1.6;
    for (const [i, a] of nodes.entries()) {
      for (const b of nodes.slice(i + 1)) {
        if (Math.hypot(a.x - b.x, a.y - b.y) > 205) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.fillStyle = i % 5 ? "#b7a8ab" : red;
      ctx.beginPath();
      ctx.arc(a.x, a.y, i % 5 ? 4 : 6, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  network(-46, -30, 14, 119);
  network(1910, 930, 6, 110);
  const logo = (i: number, x: number, y: number, w: number, h: number) => {
    const img = logos[i]!;
    const scale = Math.min(w / img.width, h / img.height);
    const dw = img.width * scale, dh = img.height * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  };
  logo(0, 265, 32, 554, 215);
  ctx.fillStyle = "#dfd5d6";
  ctx.fillRect(842, 70, 2, 140);
  logo(1, 870, 22, 238, 238);

  const tab = ctx.createLinearGradient(1490, 0, 1860, 410);
  tab.addColorStop(0, "#ff3840");
  tab.addColorStop(1, "#aa001b");
  ctx.fillStyle = tab;
  ctx.beginPath();
  ctx.roundRect(1490, -30, 372, 484, [0, 0, 186, 186]);
  ctx.fill();
  logo(2, 1510, 70, 332, 185);
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff";
  ctx.font = `700 30px ${mono}`;
  ctx.fillText("ROUND  01", 1676, 312);

  ctx.textAlign = "left";
  const text = (value: string, y: number, size: number, weight: number, color = "#191518") => {
    ctx.font = `${weight} ${size}px ${body}`;
    ctx.fillStyle = color;
    ctx.fillText(value, 275, y, 1490);
  };
  text("CERTIFICATE", 329, 92, 800);
  text("OF PARTICIPATION", 421, 92, 800);
  text("HackSprint 3.0  \u00b7  India\u2019s biggest national-level student hackathon", 493, 39, 700, red);
  text("Organised by the Department of Computer Science and Engineering", 554, 34, 700);
  text("and the Metaverse Student Association at Karpagam Academy of Higher Education.", 600, 33, 500, "#493c3e");
  text("This certifies that", 671, 34, 600);
  ctx.fillStyle = ink;
  let size = 132;
  do {
    ctx.font = `${size}px Allura, "Segoe Script", cursive`;
    size -= 2;
  } while (size >= 64 && ctx.measureText(c.name).width > 1450);
  ctx.fillText(c.name, 275, 790, 1450);
  text(`of Team ${c.team_name}`, 878, 39, 700, red);
  text("participated in the first round (idea submission) in November and December 2026.", 945, 35, 500);
  text("Keep asking questions, testing ideas and building what comes next.", 1022, 33, 600, "#754048");

  ctx.fillStyle = "#eadadd";
  ctx.fillRect(275, 1070, 1575, 2);
  text("SPONSORS", 1140, 24, 700);
  ctx.save();
  ctx.filter = "brightness(0)";
  logo(3, 275, 1166, 168, 125);
  ctx.restore();
  ctx.font = `800 10px ${body}`;
  ctx.fillStyle = "#000";
  ctx.fillText("AI & AUTOMATION SOLUTIONS", 286, 1310, 146);
  ctx.fillStyle = "#070d1a";
  ctx.beginPath();
  ctx.roundRect(488, 1183, 322, 110, 14);
  ctx.fill();
  logo(4, 501, 1193, 296, 90);
  logo(5, 853, 1193, 310, 90);
  drawVerification(ctx, c, mono, ink, "#65464a");
}

export async function drawCertificate(canvas: HTMLCanvasElement, c: CertificateData) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  if (c.round === "first") return drawFirstRound(ctx, c);
  const display = cssFont("--font-anton", "Impact, sans-serif");
  const body = cssFont("--font-inter", "system-ui, sans-serif");
  const mono = cssFont("--font-jetbrains", "monospace");
  const sponsors = CERT_SPONSORS.map((c) => ({ ...c, sponsor: SPONSORS.find((s) => s.tier === c.tier)! }));
  const [logo, kahe, sponsorLogos] = await Promise.all([
    loadImage("/3.0.png"),
    loadImage("/Sponsor/kahe.png"),
    Promise.all(sponsors.map((s) => loadImage(s.sponsor.src))),
    document.fonts.load(`80px ${display}`),
    document.fonts.load(`500 40px ${body}`),
    document.fonts.load(`700 30px ${mono}`),
  ]);

  const cx = CERT_W / 2;
  ctx.fillStyle = "#fffdf5";
  ctx.fillRect(0, 0, CERT_W, CERT_H);

  // Gold rules and layered corner ribbons.
  ctx.strokeStyle = "#ae843f";
  for (const inset of [50, 63]) {
    ctx.lineWidth = inset === 50 ? 5 : 2;
    ctx.strokeRect(inset, inset, CERT_W - inset * 2, CERT_H - inset * 2);
  }
  for (const x of [0, CERT_W]) {
    for (const y of [0, CERT_H]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(x ? -1 : 1, y ? -1 : 1);
      [INK, "#d3a85a", RED].forEach((color, i) => {
        const size = 230 - i * 52;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(size, 0);
        ctx.lineTo(0, size * 0.72);
        ctx.fill();
      });
      ctx.restore();
    }
  }

  const fit = (text: string, max: number, start: number, min: number, font: (px: number) => string) => {
    let px = start;
    ctx.font = font(px);
    while (px > min && ctx.measureText(text).width > max) ctx.font = font((px -= 2));
  };
  const line = (text: string, y: number, color = SOFT) => {
    ctx.fillStyle = color;
    ctx.fillText(text, cx, y, 1660);
  };

  // Logos on one centred row, on dark/white plates so each stays readable.
  const plate = (img: HTMLImageElement, x: number, w: number, bg: string, y = 112, h = 130, zoom = 1) => {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.fill();
    const scale = Math.min((w - 36) / img.naturalWidth, (h - 26) / img.naturalHeight) * zoom;
    ctx.drawImage(img, x + (w - img.naturalWidth * scale) / 2, y + (h - img.naturalHeight * scale) / 2, img.naturalWidth * scale, img.naturalHeight * scale);
  };
  if (logo) plate(logo, kahe ? cx - 290 : cx - 135, 270, INK, 112, 130, 1.3); // zoom: the file has wide empty margins
  if (kahe) plate(kahe, logo ? cx + 20 : cx - 135, 270, "#fff");

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = "bold 84px Georgia, serif";
  line("CERTIFICATE OF PARTICIPATION", 384, INK);
  ctx.font = `500 34px ${body}`;
  line("Presented to", 450);

  fit(c.name.toUpperCase(), 1600, 136, 60, (px) => `${px}px ${display}`);
  line(c.name.toUpperCase(), 610, RED);
  ctx.strokeStyle = "#ae843f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 620, 642);
  ctx.lineTo(cx + 620, 642);
  ctx.stroke();

  if (c.college) {
    fit(`of ${c.college}`, 1500, 38, 24, (px) => `600 ${px}px ${body}`);
    line(`of ${c.college}`, 700, INK);
  }
  if (c.team_name) {
    fit(`as a member of team “${c.team_name}”`, 1500, 36, 24, (px) => `500 ${px}px ${body}`);
    line(`as a member of team “${c.team_name}”`, c.college ? 758 : 736);
  }
  ctx.font = `500 36px ${body}`;
  line(ROUND_TEXT[c.round][0], 814);
  line(ROUND_TEXT[c.round][1], 864);

  // Sponsors: one labelled plate each. Without its logo file, a sponsor is still named.
  const plateW = 350;
  const gap = 60;
  const left = cx - (plateW * sponsors.length + gap * (sponsors.length - 1)) / 2;
  sponsors.forEach((s, i) => {
    const x = left + i * (plateW + gap);
    const img = sponsorLogos[i];
    ctx.textAlign = "center";
    ctx.font = `700 22px ${mono}`;
    ctx.fillStyle = RED;
    ctx.fillText(s.label.toUpperCase(), x + plateW / 2, 936);
    if (img) return plate(img, x, plateW, s.plate, 956, 112);
    ctx.font = `700 40px ${body}`;
    ctx.fillStyle = INK;
    ctx.fillText(s.sponsor.name, x + plateW / 2, 1026);
  });

  // Bottom row: who issued it on the left, QR on the right.
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `700 30px ${body}`;
  ctx.fillText("Organised by", 150, 1190);
  ctx.font = `500 30px ${body}`;
  ctx.fillStyle = SOFT;
  ctx.fillText("Department of Computer Science & Engineering", 150, 1236);
  ctx.fillText("and the Metaverse Students Association, KAHE", 150, 1278);

  drawVerification(ctx, c, mono, INK, SOFT);
}

function drawVerification(ctx: CanvasRenderingContext2D, c: CertificateData, mono: string, ink: string, muted: string) {
  const body = cssFont("--font-inter", "system-ui, sans-serif");
  const url = `${SITE}/verify?code=${c.code}`;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const cell = Math.floor(190 / n);
  const size = cell * n;
  const qx = CERT_W - 150 - size;
  const qy = 1118;
  ctx.fillStyle = "#fff";
  ctx.fillRect(qx - 16, qy - 16, size + 32, size + 32);
  ctx.fillStyle = ink;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect(qx + x * cell, qy + y * cell, cell, cell);
  ctx.textAlign = "right";
  ctx.font = `700 26px ${mono}`;
  ctx.fillText(c.code, qx - 44, qy + size - 46);
  ctx.font = `500 24px ${body}`;
  ctx.fillStyle = muted;
  ctx.fillText("Scan to check this certificate", qx - 44, qy + size - 10);
}
