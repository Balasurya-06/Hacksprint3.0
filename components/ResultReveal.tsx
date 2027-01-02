"use client";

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

  if (live && data) {
    return (
      <Shell preview={preview} titleId={titleId}>
        <div className="hs-container rr-board">
          <p className="hs-eyebrow">
            <span className="rr-live rr-live-on" aria-hidden="true" />
            {preview ? "Preview · as the public will see it" : "Final round results are live"}
          </p>
          <h2 id={titleId} className="hs-title hs-title--xl">
            Meet the <span className="hs-accent">finalists.</span>
          </h2>
          <p className="rr-lead">
            Congratulations to all <b>{data.shortlisted.length} teams</b> shortlisted for the HackSprint 3.0 final round. Once your email is registered, sign in to confirm your seat.
          </p>
          <TeamGrid teams={data.shortlisted} />
          {data.shortlisted.length === 0 && <p className="rr-hint">No shortlisted teams have been added yet.</p>}
          {data.waitlist.length > 0 && (
            <>
              <h3 className="rr-wait-title">Waitlist</h3>
              <p className="rr-hint">If a shortlisted team doesn&apos;t confirm by the payment deadline, we&apos;ll contact these teams in order.</p>
              <TeamGrid teams={data.waitlist} waitlist />
            </>
          )}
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

function TeamGrid({ teams, waitlist = false }: { teams: ResultTeam[]; waitlist?: boolean }) {
  return (
    <ul className={`rr-teams ${waitlist ? "rr-teams--wait" : ""}`}>
      {teams.map((t) => (
        <li key={t.code}>
          <code>{waitlist ? "Waitlist" : "Finalist"} &nbsp; / &nbsp; {t.code}</code>
          <b>{t.name}</b>
          {t.track && <span>{t.track}</span>}
        </li>
      ))}
    </ul>
  );
}
