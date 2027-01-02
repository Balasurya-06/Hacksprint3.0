"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatDate } from "@/lib/api";
import { formatIST, useResults, type ResultTeam as TeamRow } from "@/lib/useResults";

export default function ResultsBoard() {
  const { data, error } = useResults();
  const [q, setQ] = useState("");

  const filter = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows: TeamRow[]) => (needle ? rows.filter((t) => `${t.code} ${t.name} ${t.college || ""}`.toLowerCase().includes(needle)) : rows);
  }, [q]);

  return (
    <div className="ops-shell">
      <header className="ops-head">
        <div>
          <p className="ops-eyebrow">HackSprint 3.0 · Final round</p>
          <h1 className="ops-h1">
            Final round <span className="hs-accent">results</span>
          </h1>
          <p className="ops-muted">Congratulations to every team that made it. Each member pays their own entry fee and gets a personal entry pass.</p>
        </div>
        <Link href="/portal" className="ops-btn ops-btn--primary">
          Participant login →
        </Link>
      </header>

      {error && <div className="ops-alert ops-alert--error">{error}</div>}
      {!data && !error && <div className="ops-spinner" aria-label="Loading" />}

      {data && !data.published && (
        <div className="ops-card ops-card--accent">
          <h2 className="ops-h2">Results are coming soon</h2>
          <p className="ops-muted">All shortlisted teams will be announced together on <b>{formatIST(data.config.results_reveal_at)}</b>. Keep this page open: the list appears by itself.</p>
        </div>
      )}

      {data?.published && (
        <>
          <div className="ops-card ops-card--accent" style={{ marginBottom: 22 }}>
            <h2 className="ops-h2">Shortlisted? Here&apos;s what to do</h2>
            <ol className="ops-steps" style={{ marginTop: 12 }}>
              <li>
                Open the <Link className="ops-link" href="/portal">participant portal</Link> and choose &quot;First time here?&quot; to verify the email you registered with and set your own password.
              </li>
              <li>Pay your entry fee of ₹{data.config.fee_inr} through the college&apos;s official Razorpay link in the portal. Don&apos;t pay through any other link.</li>
              <li>Submit the same details and your payment ID in the portal.</li>
              <li>Once the organisers match it with the college&apos;s payment records, your personal entry pass unlocks.</li>
            </ol>
            {data.config.payment_deadline && (
              <p className="ops-small" style={{ marginTop: 12 }}>
                Deadline: <b className="ops-mono">{formatDate(data.config.payment_deadline)}</b>. Unpaid seats go to waitlisted teams.
              </p>
            )}
          </div>

          <div className="ops-toolbar">
            <input className="ops-input" placeholder="Search your team name or code…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search teams" />
            <span className="ops-small">{data.shortlisted.length} teams shortlisted</span>
          </div>

          <div className="ops-results">
            {filter(data.shortlisted).map((t) => (
              <div className="ops-result" key={t.code}>
                <code>Team ID / {t.code}</code>
                <div>
                  <b>{t.name}</b>
                  {t.college && <div className="ops-small">{t.college}</div>}
                </div>
              </div>
            ))}
          </div>
          {filter(data.shortlisted).length === 0 && <div className="ops-empty">No team matches “{q}”.</div>}

          <div className="ops-card" style={{ marginTop: 28 }}>
            <h2 className="ops-h2">Not selected this time?</h2>
            <p className="ops-muted" style={{ margin: "6px 0 14px" }}>Thank you for taking part. You can get a round 1 participation certificate with your name and team name.</p>
            <Link href="/certificate" className="ops-btn">Get my round 1 certificate →</Link>
          </div>

          {data.waitlist.length > 0 && (
            <section style={{ marginTop: 40 }}>
              <h2 className="ops-h2">Waitlist</h2>
              <p className="ops-muted" style={{ marginBottom: 14 }}>
                If a shortlisted team doesn&apos;t complete payment by the deadline, we&apos;ll contact these teams in order.
              </p>
              <div className="ops-results ops-waitlist">
                {filter(data.waitlist).map((t) => (
                  <div className="ops-result" key={t.code}>
                    <code>Team ID / {t.code}</code>
                    <b>{t.name}</b>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
