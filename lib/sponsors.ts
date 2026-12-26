/* Single source of truth for confirmed sponsors: used by the sponsors
   section (/sponsors and the home page) and by the participant entry pass.
   Every `src` is chosen to read on a LIGHT surface:
   - tint:     recolour a single-colour transparent logo (white-only originals)
   - multiply: blend away a logo's own white box so it sits on the surface
   - onDark:   the version used on a dark/red surface (organizer tile)        */

export type Tier = "organizer" | "diamond" | "platinum" | "gold" | "co" | "tech" | "community";

export interface Sponsor {
  name: string;
  tier: Tier;
  src: string;
  w: number;
  h: number;
  url?: string;
  tint?: string;
  multiply?: boolean;
  /** Optical size tweak for artwork with wide built-in margins. */
  scale?: number;
}

export const SPONSORS: Sponsor[] = [
  { name: "Vygron", tier: "organizer", src: "/Sponsor/vygron.png", w: 664, h: 569, tint: "#0b0b0d", url: "https://www.vygron.co.in/" },
  { name: "Cyberwave", tier: "diamond", src: "/Sponsor/cyberwave.png", w: 1872, h: 511, url: "https://cyberwave.com" },
  { name: "Vimani", tier: "platinum", src: "/Sponsor/vimani.png", w: 285, h: 83, multiply: true },
  { name: "Devfolio", tier: "gold", src: "/Sponsor/devfolio-logo.png", w: 308, h: 64, url: "https://devfolio.co" },
  { name: "HackIndia", tier: "gold", src: "/Sponsor/hackindia.png", w: 1600, h: 392, multiply: true, url: "https://hackindia.io" },
  { name: "Unstop", tier: "gold", src: "/Sponsor/unstop.svg", w: 2000, h: 796, url: "https://unstop.com" },
  { name: "Adaption", tier: "co", src: "/Sponsor/adaption-white.png", w: 1080, h: 368, tint: "#111114", scale: 1.55, url: "https://adaptionlabs.ai" },
  { name: "ElevenLabs", tier: "co", src: "/Sponsor/11Elevenlabs.png", w: 2082, h: 270, url: "https://elevenlabs.io" },
  { name: "Eventopia", tier: "co", src: "/Sponsor/eventopia-white.png", w: 256, h: 85, tint: "#6b3fb0", url: "https://eventopia.in" },
  { name: "SSO Jet", tier: "tech", src: "/Sponsor/ssojet-white.png", w: 556, h: 156, tint: "#111114", scale: 1.15 },
  { name: "Craftora", tier: "community", src: "/Sponsor/craftora.png", w: 1920, h: 641, scale: 1.2 },
  { name: "Osen", tier: "community", src: "/Sponsor/osen-white.png", w: 785, h: 270, tint: "#111114" },
];

export const TIER_LABEL: Record<Tier, string> = {
  organizer: "Organizing Partner",
  diamond: "Diamond",
  platinum: "Platinum",
  gold: "Gold",
  co: "Co-Sponsor",
  tech: "Tech Partner",
  community: "Community Partner",
};

/* Optical sizing: give every logo the same visual area, so a wide wordmark
   and a square mark look equally heavy. Returns width × height in px. */
export function logoBox(s: Pick<Sponsor, "w" | "h" | "scale">, area: number, maxH = Infinity, maxW = Infinity) {
  const r = s.w / s.h;
  const k = s.scale ?? 1;
  maxH *= k;
  maxW *= k;
  let w = Math.sqrt(area * r) * k;
  let h = w / r;
  if (h > maxH) [h, w] = [maxH, maxH * r];
  if (w > maxW) [w, h] = [maxW, maxW / r];
  return { w: Math.round(w), h: Math.round(h) };
}
