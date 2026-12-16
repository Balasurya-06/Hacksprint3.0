import qrcode from "qrcode-generator";

/* Participation certificate: A4 landscape, drawn on a canvas so the preview and the
   downloaded image are the same. The QR opens the public page that confirms it. */

export type CertificateData = { code: string; name: string; college: string; team_name: string; issued_at: string };

export const CERT_W = 2000;
export const CERT_H = 1414;
const SITE = "https://www.hacksprint.tech";
const INK = "#17110f";
const RED = "#c9141a";
const SOFT = "#6b5d57";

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

export async function drawCertificate(canvas: HTMLCanvasElement, c: CertificateData) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const display = cssFont("--font-anton", "Impact, sans-serif");
  const body = cssFont("--font-inter", "system-ui, sans-serif");
  const mono = cssFont("--font-jetbrains", "monospace");
  const [logo, kahe] = await Promise.all([
    loadImage("/3.0.png"),
    loadImage("/Sponsor/kahe.png"),
    document.fonts.load(`80px ${display}`),
    document.fonts.load(`500 40px ${body}`),
    document.fonts.load(`700 30px ${mono}`),
  ]);

  const cx = CERT_W / 2;
  ctx.fillStyle = "#faf6ef";
  ctx.fillRect(0, 0, CERT_W, CERT_H);

  // Frame: a heavy red band top and bottom, a fine line inside.
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, CERT_W, 26);
  ctx.fillRect(0, CERT_H - 26, CERT_W, 26);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.strokeRect(56, 78, CERT_W - 112, CERT_H - 156);

  const fit = (text: string, max: number, start: number, min: number, font: (px: number) => string) => {
    let px = start;
    ctx.font = font(px);
    while (px > min && ctx.measureText(text).width > max) ctx.font = font((px -= 2));
  };
  const line = (text: string, y: number, color = SOFT) => {
    ctx.fillStyle = color;
    ctx.fillText(text, cx, y);
  };

  // Logos on one centred row, on dark/white plates so each stays readable.
  const rowY = 122;
  const plate = (img: HTMLImageElement, x: number, w: number, bg: string) => {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x, rowY, w, 130, 16);
    ctx.fill();
    const scale = Math.min((w - 36) / img.naturalWidth, 100 / img.naturalHeight);
    ctx.drawImage(img, x + (w - img.naturalWidth * scale) / 2, rowY + (130 - img.naturalHeight * scale) / 2, img.naturalWidth * scale, img.naturalHeight * scale);
  };
  if (logo) plate(logo, kahe ? cx - 290 : cx - 135, 270, INK);
  if (kahe) plate(kahe, logo ? cx + 20 : cx - 135, 270, "#fff");

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `116px ${display}`;
  line("CERTIFICATE OF PARTICIPATION", 412, INK);
  ctx.font = `500 34px ${body}`;
  line("This is to certify that", 506);

  fit(c.name.toUpperCase(), 1600, 150, 60, (px) => `${px}px ${display}`);
  line(c.name.toUpperCase(), 676, RED);
  ctx.strokeStyle = "rgba(23,17,15,0.25)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 620, 712);
  ctx.lineTo(cx + 620, 712);
  ctx.stroke();

  if (c.college) {
    fit(`of ${c.college}`, 1500, 38, 24, (px) => `600 ${px}px ${body}`);
    line(`of ${c.college}`, 776, INK);
  }
  fit(`as a member of team “${c.team_name}”`, 1500, 36, 24, (px) => `500 ${px}px ${body}`);
  line(`as a member of team “${c.team_name}”`, 836);
  ctx.font = `500 36px ${body}`;
  line("took part in the final round of HackSprint 3.0, a 36-hour national-level hackathon", 892);
  line("held on 5–6 February 2027 at Karpagam Academy of Higher Education, Coimbatore.", 946);

  // Bottom row: who issued it on the left, QR on the right.
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `700 30px ${body}`;
  ctx.fillText("Organised by", 150, 1120);
  ctx.font = `500 30px ${body}`;
  ctx.fillStyle = SOFT;
  ctx.fillText("Department of Computer Science & Engineering", 150, 1166);
  ctx.fillText("and the Metaverse Students Association, KAHE", 150, 1208);

  const url = `${SITE}/verify?code=${c.code}`;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const cell = Math.floor(210 / n);
  const size = cell * n;
  const qx = CERT_W - 150 - size;
  const qy = 1050;
  ctx.fillStyle = "#fff";
  ctx.fillRect(qx - 16, qy - 16, size + 32, size + 32);
  ctx.fillStyle = INK;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect(qx + x * cell, qy + y * cell, cell, cell);
  ctx.textAlign = "right";
  ctx.font = `700 26px ${mono}`;
  ctx.fillText(c.code, qx - 44, qy + size - 46);
  ctx.font = `500 24px ${body}`;
  ctx.fillStyle = SOFT;
  ctx.fillText("Scan to check this certificate", qx - 44, qy + size - 10);
}
