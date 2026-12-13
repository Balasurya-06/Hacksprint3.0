"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { api, errorText, initSession } from "@/lib/api";

/* Home-page result reveal: a team types its name, sits through a 10-second
   countdown, then the verdict lands. The lookup runs during the countdown,
   so the wait is pure theatre — the answer is ready before it ends. */

const COUNT_FROM = 10;

type TeamInfo = { code: string; name: string; track: string; members: number };
type Verdict =
  | { kind: "shortlisted"; team: TeamInfo }
  | { kind: "waitlist"; team: TeamInfo }
  | { kind: "not_found" }
  | { kind: "unpublished" }
  | { kind: "error"; message: string };

type CheckResponse = {
  published: boolean;
  status?: "shortlisted" | "waitlist" | "not_found";
  team?: { code: string; name: string; track: string; members: number };
};

const SUSPENSE = [
  "Unsealing the judges' verdict…",
  "Scanning every submission…",
  "Cross-checking the shortlist…",
  "The jury has spoken…",
  "Matching your team name…",
  "Hold your breath…",
  "Almost there…",
  "This is it…",
  "Brace yourself…",
  "Opening the envelope…",
];

/* Deterministic scatter for the confetti, so render stays pure. */
const CONFETTI = Array.from({ length: 48 }, (_, i) => {
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return {
    left: `${r(1) * 100}%`,
    delay: `${r(2) * 0.9}s`,
    dur: `${2.4 + r(3) * 2.2}s`,
    drift: `${(r(4) - 0.5) * 260}px`,
    spin: `${(r(5) - 0.5) * 1440}deg`,
    color: ["#e5191f", "#f4eee4", "#4ade80", "#ffd34d", "#ff7a70"][i % 5],
    w: `${6 + r(6) * 8}px`,
  };
});

/* Project submissions close at the end of 28 Dec 2026 (IST), same as the hero countdown. */
const SUBMISSIONS_CLOSE = new Date("2026-12-28T23:59:59+05:30").getTime();
const DEFAULT_REVEAL_AT = "2027-01-05T17:00:00+05:30";
const DEVFOLIO_URL = "https://hacksprint-3.devfolio.co/overview";

type SessionConfig = { config?: { results_published: boolean; results_reveal_at?: string | null } };

/** preview: organiser console only. Skips the date lock and asks the admin endpoint. */
export default function ResultReveal({ preview = false }: { preview?: boolean }) {
  const [cfg, setCfg] = useState<{ live: boolean; revealAt: number } | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [team, setTeam] = useState("");
  const [phase, setPhase] = useState<"idle" | "countdown" | "reveal">("idle");
  const [count, setCount] = useState(COUNT_FROM);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [asked, setAsked] = useState("");
  const pending = useRef<Verdict | null>(null);
  const runId = useRef(0);
  const overlayRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const readConfig = useCallback((r: SessionConfig) => {
    setCfg({ live: !!r.config?.results_published, revealAt: new Date(r.config?.results_reveal_at || DEFAULT_REVEAL_AT).getTime() });
  }, []);

  useEffect(() => {
    if (preview) return;
    initSession<SessionConfig>()
      .then(readConfig)
      .catch(() => setCfg({ live: false, revealAt: new Date(DEFAULT_REVEAL_AT).getTime() }));
  }, [preview, readConfig]);

  const mode: "loading" | "waiting" | "finalising" | "live" = preview
    ? "live"
    : !cfg
      ? "loading"
      : cfg.live
        ? "live"
        : now === null
          ? "loading"
          : now < cfg.revealAt
            ? "waiting"
            : "finalising";

  /* Clock for the announcement countdown (only while results are locked). */
  useEffect(() => {
    if (preview || cfg?.live) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [preview, cfg?.live]);

  /* Once the announcement time passes, check for the results every 20 s until they're out. */
  useEffect(() => {
    if (mode !== "finalising") return;
    const poll = () => api<SessionConfig>("session").then(readConfig).catch(() => undefined);
    poll();
    const t = window.setInterval(poll, 20_000);
    return () => window.clearInterval(t);
  }, [mode, readConfig]);

  /* One tick per second; at zero, show the verdict as soon as it's in. */
  useEffect(() => {
    if (phase !== "countdown") return;
    if (count > 0) {
      if (count <= 3 && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(60);
      const t = window.setTimeout(() => setCount((c) => c - 1), 1000);
      return () => window.clearTimeout(t);
    }
    // At zero: land the verdict as soon as the lookup is in (it almost always already is).
    const t = window.setInterval(() => {
      const v = pending.current;
      if (!v) return;
      window.clearInterval(t);
      setVerdict(v);
      setPhase("reveal");
      if (v.kind === "shortlisted") navigator.vibrate?.([120, 60, 120, 60, 240]);
    }, 120);
    return () => window.clearInterval(t);
  }, [phase, count]);

  /* Lock the page behind the overlay and move focus into it. */
  useEffect(() => {
    if (phase === "idle") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    overlayRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, [phase]);

  const close = useCallback(() => {
    runId.current += 1;
    setPhase("idle");
    setVerdict(null);
    pending.current = null;
    window.setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  useEffect(() => {
    if (phase !== "reveal") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, close]);

  const start = (e: FormEvent) => {
    e.preventDefault();
    const name = team.trim();
    if (name.length < 2) return;
    const id = ++runId.current;
    pending.current = null;
    setAsked(name);
    setVerdict(null);
    setCount(COUNT_FROM);
    setPhase("countdown");
    api<CheckResponse>(preview ? "admin/results/preview" : "results/check", { body: { team: name } })
      .then((r): Verdict => {
        if (!r.published) return { kind: "unpublished" };
        if (r.status === "shortlisted" && r.team) return { kind: "shortlisted", team: r.team };
        if (r.status === "waitlist" && r.team) return { kind: "waitlist", team: r.team };
        return { kind: "not_found" };
      })
      .catch((err): Verdict => ({ kind: "error", message: errorText(err) }))
      .then((v) => {
        if (runId.current === id) pending.current = v;
      });
  };

  const progress = (COUNT_FROM - count) / COUNT_FROM;
  const urgent = phase === "countdown" && count <= 3 && count > 0;

  const left = cfg && now !== null ? Math.max(0, cfg.revealAt - now) : 0;
  const clock = [
    { v: Math.floor(left / 86_400_000), l: "Days" },
    { v: Math.floor((left % 86_400_000) / 3_600_000), l: "Hrs" },
    { v: Math.floor((left % 3_600_000) / 60_000), l: "Mins" },
    { v: Math.floor((left % 60_000) / 1000), l: "Secs" },
  ];
  const submissionsOpen = now === null || now < SUBMISSIONS_CLOSE;
  const live = mode === "live";

  return (
    <section id={preview ? undefined : "results"} className={`rr-section ${preview ? "rr-section--embed" : ""}`} aria-labelledby={preview ? undefined : "results-title"}>
      <div className="hs-bg-grid" aria-hidden="true" />
      <div className="rr-glow" aria-hidden="true" />
      <div className="hs-container rr-inner">
        <div className="rr-copy">
          <p className="hs-eyebrow">
            <span className={`rr-live ${live ? "rr-live-on" : ""}`} aria-hidden="true" />
            {live ? "Final round results are live" : "Results · 5 Jan 2027 · 5:00 PM IST"}
          </p>
          {live ? (
            <>
              <h2 id={preview ? undefined : "results-title"} className="hs-title hs-title--xl">
                Are you <span className="hs-accent">in?</span>
              </h2>
              <p className="rr-lead">
                The judges have made their call. Type your team name exactly as you registered it and face the verdict. Shortlisted teams can log in to the participant dashboard right after.
              </p>
            </>
          ) : (
            <>
              <h2 id="results-title" className="hs-title hs-title--xl">
                The verdict drops <span className="hs-accent">Jan 5.</span>
              </h2>
              <p className="rr-lead">
                The shortlist for the HackSprint 3.0 final round will be announced on <b>5 January 2027 at 5:00 PM</b>. Come back here, type your team name and find out if you made the cut.
              </p>
              {submissionsOpen ? (
                <div className="rr-callout">
                  <p className="rr-callout-tag">Submission deadline · 28 Dec 2026</p>
                  <p>
                    <b>Haven&apos;t submitted yet?</b> The shortlist is picked only from submitted projects. Get your project in on Devfolio before the deadline and grab your shot at the final round. Don&apos;t leave it to the last hour.
                  </p>
                  <a href={DEVFOLIO_URL} target="_blank" rel="noreferrer" className="rr-callout-btn">
                    Submit your project <span aria-hidden="true">↗</span>
                  </a>
                </div>
              ) : (
                <div className="rr-callout">
                  <p className="rr-callout-tag">Submissions closed</p>
                  <p>
                    <b>Thank you for sprinting with us.</b> The jury is reviewing every project right now. Results land on 5 January at 5:00 PM.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <div className="rr-console">
          <span className="rr-corner rr-tl" aria-hidden="true" />
          <span className="rr-corner rr-tr" aria-hidden="true" />
          <span className="rr-corner rr-bl" aria-hidden="true" />
          <span className="rr-corner rr-br" aria-hidden="true" />
          <div className="rr-console-head">
            <span>{preview ? "RESULT_TERMINAL · PREVIEW" : "RESULT_TERMINAL"}</span>
            <span className={live ? "rr-status-open" : "rr-status-sealed"}>{mode === "loading" ? "…" : live ? "● OPEN" : "■ SEALED"}</span>
          </div>

          {mode === "loading" && <div className="rr-loading" aria-label="Loading" />}

          {mode === "waiting" && (
            <div className="rr-sealed">
              <p className="rr-label">Results unlock in</p>
              <div className="rr-clock" role="timer" aria-label={`${clock[0].v} days, ${clock[1].v} hours, ${clock[2].v} minutes until the results`}>
                {clock.map((c) => (
                  <div key={c.l} className="rr-clock-cell" aria-hidden="true">
                    <b>{String(c.v).padStart(2, "0")}</b>
                    <span>{c.l}</span>
                  </div>
                ))}
              </div>
              <div className="rr-sealed-row">
                <div className="rr-stamp">Sealed</div>
                <p>Unlocks on 5 Jan 2027 at 5:00 PM IST. Until then, nobody can see the shortlist, not even by guessing team names.</p>
              </div>
            </div>
          )}

          {mode === "finalising" && (
            <div className="rr-sealed">
              <div className="rr-stamp">Any minute</div>
              <p>The results are being finalised. This page checks automatically, so stay right here.</p>
            </div>
          )}

          {live && (
            <form className="rr-form" onSubmit={start}>
              <label htmlFor={preview ? "result-team-preview" : "result-team"} className="rr-label">
                Team name
              </label>
              <div className="rr-input-wrap">
                <span className="rr-prompt" aria-hidden="true">
                  &gt;
                </span>
                <input
                  id={preview ? "result-team-preview" : "result-team"}
                  ref={inputRef}
                  className="rr-input"
                  value={team}
                  onChange={(e) => setTeam(e.target.value)}
                  placeholder="e.g. Byte Busters"
                  maxLength={80}
                  autoComplete="off"
                  spellCheck={false}
                  required
                />
              </div>
              <button className="rr-go" disabled={team.trim().length < 2 || phase !== "idle"}>
                Reveal my result
                <span aria-hidden="true">→</span>
              </button>
              <p className="rr-hint">Tip: your team code (like HS3-T012) works too. Once you start, there&apos;s no going back.</p>
            </form>
          )}

          {live && !preview && (
            <div className="rr-console-foot">
              Already know you&apos;re in?{" "}
              <Link href="/portal" className="rr-foot-link">
                Participant login →
              </Link>
            </div>
          )}
        </div>
      </div>

      {phase !== "idle" &&
        createPortal(
          <div
            ref={overlayRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={phase === "countdown" ? "Revealing your result" : "Your result"}
            className={`rr-overlay ${urgent ? "rr-urgent" : ""} ${phase === "reveal" && verdict ? `rr-v-${verdict.kind}` : ""}`}
            style={{ "--p": progress } as CSSProperties}
          >
            <div className="rr-scan" aria-hidden="true" />
            <div className="rr-vignette" aria-hidden="true" />

            {phase === "countdown" && (
              <div className="rr-count-wrap">
                <p className="rr-count-team">
                  Checking <b>{asked}</b>
                </p>
                <div className="rr-ring-box">
                  <span className="rr-pulse" aria-hidden="true" />
                  <span className={`rr-pulse rr-pulse2`} aria-hidden="true" />
                  <svg className="rr-ring" viewBox="0 0 120 120" aria-hidden="true">
                    <circle cx="60" cy="60" r="54" className="rr-ring-bg" />
                    <circle cx="60" cy="60" r="54" className="rr-ring-fg" style={{ strokeDashoffset: `${339.3 * progress}` }} />
                  </svg>
                  <span key={count} className="rr-count" aria-hidden="true">
                    {count > 0 ? count : "!"}
                  </span>
                </div>
                <p key={`l${count}`} className="rr-suspense" aria-hidden="true">
                  {SUSPENSE[Math.min(SUSPENSE.length - 1, COUNT_FROM - count)]}
                </p>
                <div className="rr-bar" aria-hidden="true">
                  {Array.from({ length: COUNT_FROM }, (_, i) => (
                    <i key={i} className={i < COUNT_FROM - count ? "rr-bar-on" : ""} />
                  ))}
                </div>
                <p className="sr-only" aria-live="polite">
                  {count === COUNT_FROM ? "Your result will be revealed in 10 seconds." : count === 0 ? "Opening the result." : ""}
                </p>
              </div>
            )}

            {phase === "reveal" && verdict && (
              <>
                {verdict.kind === "shortlisted" && (
                  <div className="rr-confetti" aria-hidden="true">
                    {CONFETTI.map((c, i) => (
                      <i
                        key={i}
                        style={{ left: c.left, background: c.color, width: c.w, animationDelay: c.delay, animationDuration: c.dur, "--drift": c.drift, "--spin": c.spin } as CSSProperties}
                      />
                    ))}
                  </div>
                )}
                <div className="rr-flash" aria-hidden="true" />
                <div className="rr-verdict" aria-live="assertive">
                  <VerdictBody verdict={verdict} asked={asked} onAgain={close} />
                </div>
                <button className="rr-close" onClick={close} aria-label="Close">
                  ✕
                </button>
              </>
            )}
          </div>,
          document.body,
        )}
    </section>
  );
}

function VerdictBody({ verdict, asked, onAgain }: { verdict: Verdict; asked: string; onAgain: () => void }) {
  if (verdict.kind === "shortlisted") {
    return (
      <>
        <p className="rr-v-tag">{verdict.team.code} · Shortlisted for the final round</p>
        <h3 className="rr-v-title">
          You&apos;re <span>in.</span>
        </h3>
        <p className="rr-v-team">{verdict.team.name}</p>
        <p className="rr-v-text">
          Congratulations! See you at the HackSprint 3.0 final round. Every member can now log in to the participant dashboard with their registered email to confirm their seat.
        </p>
        <div className="rr-v-actions">
          <Link href="/portal" className="rr-v-primary">
            Open participant dashboard →
          </Link>
          <button className="rr-v-ghost" onClick={onAgain}>
            Check another team
          </button>
        </div>
      </>
    );
  }
  if (verdict.kind === "waitlist") {
    return (
      <>
        <p className="rr-v-tag">{verdict.team.code} · Waitlist</p>
        <h3 className="rr-v-title">
          So <span>close.</span>
        </h3>
        <p className="rr-v-team">{verdict.team.name}</p>
        <p className="rr-v-text">
          You&apos;re on the waitlist. If a shortlisted team doesn&apos;t confirm by the payment deadline, we&apos;ll contact waitlisted teams in order. Keep your phone and inbox close.
        </p>
        <div className="rr-v-actions">
          <button className="rr-v-ghost" onClick={onAgain}>
            Check another team
          </button>
        </div>
      </>
    );
  }
  if (verdict.kind === "not_found") {
    return (
      <>
        <p className="rr-v-tag">No match for “{asked}”</p>
        <h3 className="rr-v-title">
          Not on the <span>list.</span>
        </h3>
        <p className="rr-v-text">
          We couldn&apos;t find this team among the finalists. Check the spelling exactly as you registered, or try your team code. If it still doesn&apos;t show up, thank you for sprinting with us — there&apos;s always the next one.
        </p>
        <div className="rr-v-actions">
          <button className="rr-v-primary" onClick={onAgain}>
            Try again
          </button>
        </div>
      </>
    );
  }
  if (verdict.kind === "unpublished") {
    return (
      <>
        <p className="rr-v-tag">Patience</p>
        <h3 className="rr-v-title">
          Still <span>sealed.</span>
        </h3>
        <p className="rr-v-text">The results haven&apos;t been announced yet. Come back when they drop.</p>
        <div className="rr-v-actions">
          <button className="rr-v-ghost" onClick={onAgain}>
            Close
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="rr-v-tag">Connection problem</p>
      <h3 className="rr-v-title">
        Try <span>again.</span>
      </h3>
      <p className="rr-v-text">{verdict.message}</p>
      <div className="rr-v-actions">
        <button className="rr-v-primary" onClick={onAgain}>
          Back
        </button>
      </div>
    </>
  );
}
