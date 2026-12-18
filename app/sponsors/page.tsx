import Image from "next/image";
import type { CSSProperties } from "react";
import { SPONSORS, TIER_LABEL, logoBox, type Sponsor, type Tier } from "@/lib/sponsors";
import "../sponsors.css";

/* ── Sponsor wall ──
   A grid of light "paper" tiles: the organizer gets a black feature tile,
   and Organizer, Diamond, Platinum and Gold share one tile and logo size,
   then the smaller partner tiles, and the last slot invites new partners. Logos keep their
   brand colours; corners are chamfered like the entry pass. */

const SPONSOR_DECK = "/pdf/HS3_SPONSORSHIP_PROPOSAL_FINAL%20(1).pdf";

/* Visual area per tier (px²) and caps; the top four tiers are equal. */
const SIZE: Record<Tier, { area: number; maxH: number; maxW: number }> = {
  organizer: { area: 12000, maxH: 90, maxW: 240 },
  diamond: { area: 12000, maxH: 90, maxW: 240 },
  platinum: { area: 12000, maxH: 90, maxW: 240 },
  gold: { area: 12000, maxH: 90, maxW: 240 },
  co: { area: 6000, maxH: 50, maxW: 210 },
  tech: { area: 6000, maxH: 50, maxW: 210 },
  community: { area: 6000, maxH: 50, maxW: 210 },
};

function Logo({ s, onDark = false }: { s: Sponsor; onDark?: boolean }) {
  const { area, maxH, maxW } = SIZE[s.tier];
  const { w } = logoBox(s, area, maxH, maxW);
  const box = { "--lw": `${w}px`, aspectRatio: `${s.w} / ${s.h}` } as CSSProperties;

  // Single-colour transparent logos are recoloured with a mask (crisp at any size).
  if (s.tint && !onDark) {
    return (
      <span
        role="img"
        aria-label={`${s.name} logo`}
        className="spw-logo spw-logo--mask"
        style={{ ...box, backgroundColor: s.tint, WebkitMaskImage: `url(${s.src})`, maskImage: `url(${s.src})` }}
      />
    );
  }
  return (
    <Image
      src={s.src}
      alt={`${s.name} logo`}
      width={s.w}
      height={s.h}
      className={`spw-logo${s.multiply && !onDark ? " spw-logo--multiply" : ""}`}
      style={{ ...box, height: "auto" }}
      sizes={`${w}px`}
      unoptimized={s.src.endsWith(".svg")}
    />
  );
}

function Tile({ s }: { s: Sponsor }) {
  const featured = s.tier === "organizer";
  const body = (
    <>
      <span className="spw-tag">
        <i aria-hidden="true" />
        {TIER_LABEL[s.tier]}
      </span>
      {s.url && (
        <span className="spw-go" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square">
            <path d="M7 17 17 7M8 7h9v9" />
          </svg>
        </span>
      )}
      <span className="spw-stage">
        <Logo s={s} onDark={featured} />
      </span>
    </>
  );
  const cls = `spw-tile spw-tile--${s.tier} hs-reveal`;
  return s.url ? (
    <a href={s.url} target="_blank" rel="noreferrer" className={cls} aria-label={`${s.name}, ${TIER_LABEL[s.tier]}, visit website`}>
      {body}
    </a>
  ) : (
    <div className={cls} aria-label={`${s.name}, ${TIER_LABEL[s.tier]}`}>
      {body}
    </div>
  );
}

export default function SponsorsPage() {
  return (
    <section aria-labelledby="sponsors-title" className="hs-section spw">
      <div className="hs-container spw-inner">
        <header className="spw-head">
          <div>
            <p className="hs-eyebrow">Partners &amp; sponsors</p>
            <h2 id="sponsors-title" className="hs-title">
              Backed by <span className="hs-accent">builders</span>
            </h2>
          </div>
          <p className="spw-sub">
            The companies and communities putting their name behind 500+ student innovators at HackSprint 3.0.
          </p>
        </header>

        <div className="spw-wall">
          {SPONSORS.map((s) => (
            <Tile key={s.name} s={s} />
          ))}
          <a href={SPONSOR_DECK} target="_blank" rel="noreferrer" className="spw-tile spw-tile--cta hs-reveal">
            <span className="spw-cta-plus" aria-hidden="true">+</span>
            <strong>Your brand here</strong>
            <span className="spw-cta-link">Become a partner →</span>
          </a>
        </div>
      </div>
    </section>
  );
}
