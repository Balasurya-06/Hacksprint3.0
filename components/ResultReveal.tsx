"use client";

import { useState } from "react";
import Link from "next/link";
import { formatIST, useResults, type ResultTeam } from "@/lib/useResults";

/* Home-page results: a countdown to the time the admin set, then every
   team's result appears at once. Nobody has to type a team name. */

/* Project submissions close at the end of 28 Dec 2026 (IST), same as the hero countdown. */
const SUBMISSIONS_CLOSE = new Date("2026-12-28T23:59:59+05:30").getTime();
const DEVFOLIO_URL = "https://hacksprint-3.devfolio.co/overview";

/** preview: organiser console only. Shows the list before it's public. */
export default function ResultReveal({ preview = false }: { preview?: boolean }) {
  const { data, error, published: live, revealAt, due, msLeft } = useResults(preview ? "admin/results/preview" : "results");
  const titleId = preview ? undefined : "results-title";

  const [query, setQuery] = useState("");
  const [compact, setCompact] = useState(false);
  const [replay, setReplay] = useState(0);
  if (live && data) {
    const needle = query.trim().toLowerCase();
    const matches = (team: ResultTeam) => `${team.code} ${team.name} ${team.college || ""}`.toLowerCase().includes(needle);
    const finalists = data.shortlisted.filter(matches);
    const reserves = data.waitlist.filter(matches);
    return (
      <Shell preview={preview} titleId={titleId}>
        <div className="hs-container rr-board">
          <header className="rr-poster">
            <div>
              <p>HackSprint 3.0 &nbsp; / &nbsp; {preview ? "Preview" : "Results live"}</p>
              <h2 id={titleId}>Meet the<br /><em>finalists</em></h2>
              <div className="rr-count">{data.shortlisted.length} {data.shortlisted.length === 1 ? "team" : "teams"} shortlisted for the final round</div>
            </div>
            <Trophy key={replay} />
          </header>
          <div className="rr-tools">
            <label>
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
              <input type="search" aria-label="Search by team name, ID or college" placeholder="Team name, ID or college" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <button type="button" aria-pressed={compact} onClick={() => setCompact(!compact)}>
              <svg aria-hidden="true" viewBox="0 0 20 20" width="18" stroke="currentColor" strokeWidth="2"><path d="M2 4h2m3 0h11M2 10h2m3 0h11M2 16h2m3 0h11"/></svg>
              Compact list
            </button>
            {preview && <button className="rr-replay" type="button" onClick={() => setReplay((n) => n + 1)}>
              <svg aria-hidden="true" viewBox="0 0 20 20" width="18" stroke="currentColor" fill="none" strokeWidth="2"><path d="M3 9a7 7 0 1 1 1 5M3 3v6h6"/></svg>
              Replay reveal
            </button>}
          </div>
          <div role="status" className="rr-matches">{needle && `Matching teams: ${finalists.length + reserves.length}`}</div>
          <div key={replay} className={compact ? "rr-compact" : undefined}>
            {finalists.length > 0 && <TeamGrid teams={finalists} />}
            {!finalists.length && !reserves.length && <p className="rr-hint" role="status">
              {query.trim() ? "No matching teams. Check the name or ID." : "No teams have been added yet."}
            </p>}
            {reserves.length > 0 && (
              <>
                <h3 className="rr-wait-title">Waitlist</h3>
                <p className="rr-hint">If a place opens up, we&apos;ll contact these teams in order.</p>
                <TeamGrid teams={reserves} waitlist />
              </>
            )}
          </div>
          {!preview && (
            <Link href="/portal" className="rr-go rr-go--link">
              Participant login <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
      </Shell>
    );
  }

  const when = revealAt === null ? "" : formatIST(revealAt);
  const day = revealAt === null ? "soon." : `${new Date(revealAt).toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", month: "short", day: "numeric" })}.`;
  const left = msLeft ?? 0;
  const clock = [
    { v: Math.floor(left / 86_400_000), l: "Days" },
    { v: Math.floor((left % 86_400_000) / 3_600_000), l: "Hrs" },
    { v: Math.floor((left % 3_600_000) / 60_000), l: "Mins" },
    { v: Math.floor((left % 60_000) / 1000), l: "Secs" },
  ];
  const submissionsOpen = revealAt === null || msLeft === null || revealAt - msLeft < SUBMISSIONS_CLOSE;

  return (
    <Shell preview={preview} titleId={titleId}>
      <div className="hs-container rr-inner">
        <div className="rr-copy">
          <p className="hs-eyebrow">
            <span className="rr-live" aria-hidden="true" />
            Results{when && ` · ${when}`}
          </p>
          <h2 id={titleId} className="hs-title hs-title--xl">
            Finalists announced <span className="hs-accent">{day}</span>
          </h2>
          <p className="rr-lead">
            {when ? (
              <>
                All shortlisted teams for the HackSprint 3.0 final round will be announced together on <b>{when}</b>. The full list appears right here at that moment.
              </>
            ) : (
              "All shortlisted teams for the HackSprint 3.0 final round will be announced together, right here."
            )}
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
                <b>Thank you for sprinting with us.</b> The jury is reviewing every project right now.
              </p>
            </div>
          )}
        </div>

        <div className="rr-console">
          <span className="rr-corner rr-tl" aria-hidden="true" />
          <span className="rr-corner rr-tr" aria-hidden="true" />
          <span className="rr-corner rr-bl" aria-hidden="true" />
          <span className="rr-corner rr-br" aria-hidden="true" />
          <div className="rr-console-head">
            <span>RESULT_TERMINAL</span>
            <span className="rr-status-sealed">■ SEALED</span>
          </div>

          {!data ? (
            error ? <p className="rr-hint">{error} Retrying…</p> : <div className="rr-loading" aria-label="Loading" />
          ) : due ? (
            <div className="rr-sealed">
              <div className="rr-stamp">Any moment</div>
              <p>The results are being opened. This page updates by itself, so stay right here.</p>
            </div>
          ) : (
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
                <p>Every team&apos;s result opens at the same time. Keep this page open and the list appears by itself.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ preview, titleId, children }: { preview: boolean; titleId?: string; children: React.ReactNode }) {
  return (
    <section id={preview ? undefined : "results"} className={`rr-section ${preview ? "rr-section--embed" : ""}`} aria-labelledby={titleId}>
      <div className="hs-bg-grid" aria-hidden="true" />
      <div className="rr-glow" aria-hidden="true" />
      {children}
    </section>
  );
}

function Trophy() {
  return (
    <svg className="rr-trophy" viewBox="0 0 360 300" aria-hidden="true">
      <g fill="#ffdf78">
        <path d="M53 36q1 20 18 22-17 2-18 22-2-20-18-22 16-2 18-22M300 150q2 27 23 29-21 2-23 29-2-27-23-29 21-2 23-29M90 198l6 13 14 4-14 5-6 14-5-14-14-5 14-4Z"/>
        <path d="m102 12 8 15-7 4-8-16zm185 23-13 12-5-6 13-12zM38 146l18 6-3 8-18-6zm217 91 15 12-6 7-15-12z"/>
      </g>
      <g transform="rotate(9 180 150)" stroke="#211416" strokeWidth="7" strokeLinejoin="round">
        <path d="M111 76H55q3 82 85 89m109-89h56q-3 82-85 89" fill="none" strokeWidth="22"/>
        <path d="M111 76H55q3 82 85 89m109-89h56q-3 82-85 89" fill="none" stroke="#ffcb52" strokeWidth="9"/>
        <path fill="#ffbe41" d="M165 163q4 49-31 63v14h92v-14q-35-14-31-63Z"/>
        <path fill="#ffe795" d="M96 47h168c0 94-40 140-84 140S96 141 96 47Z"/>
        <path fill="#ffb629" stroke="none" d="M184 183q70-5 76-124h-34q-2 97-42 124"/>
        <path stroke="#fff9df" strokeLinecap="round" fill="none" d="M119 76q3 30 14 48"/>
        <rect x="86" y="37" width="188" height="23" rx="10" fill="#fff3ce"/>
        <path fill="#ed2529" strokeWidth="5" d="m180 78 11 22 25 4-18 17 4 24-22-11-22 11 4-24-18-17 25-4Z"/>
        <rect x="117" y="231" width="126" height="37" rx="5" fill="#211416"/>
        <path d="M141 249h78" stroke="#ffde79"/>
      </g>
    </svg>
  );
}

function TeamGrid({ teams, waitlist = false }: { teams: ResultTeam[]; waitlist?: boolean }) {
  return (
    <ul className={`rr-teams ${waitlist ? "rr-teams--wait" : ""}`}>
      {teams.map((t, i) => (
        <li key={t.code} style={{ animationDelay: `${Math.min(i, 12) * 55}ms` }}>
          <code>{t.code}</code>
          <small>{waitlist ? "Waitlist" : "Finalist"}</small>
          <b>{t.name}</b>
          {t.college && <span>{t.college}</span>}
        </li>
      ))}
    </ul>
  );
}
