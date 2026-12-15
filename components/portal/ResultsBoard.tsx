"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";

type TeamRow = { code: string; name: string; track: string };
type Results = {
  published: boolean;
  shortlisted: TeamRow[];
  waitlist: TeamRow[];
  config?: { fee_inr: number; payment_deadline: string | null };
};

export default function ResultsBoard() {
  const [data, setData] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    api<Results>("results").then(setData).catch((e) => setError(errorText(e)));
  }, []);

  const filter = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows: TeamRow[]) => (needle ? rows.filter((t) => `${t.code} ${t.name}`.toLowerCase().includes(needle)) : rows);
  }, [q]);

  return (
    <div className="ops-shell">
      <header className="ops-head">
        <div>
          <p className="ops-eyebrow">HackSprint 3.0 · Final round</p>
          <h1 className="ops-h1">
            Shortlisted <span className="hs-accent">teams</span>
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
          <p className="ops-muted">The shortlist hasn&apos;t been announced yet. Follow our Instagram and community groups. We&apos;ll email every shortlisted participant too.</p>
        </div>
      )}

      {data?.published && (
        <>
          <div className="ops-card ops-card--accent" style={{ marginBottom: 22 }}>
            <h2 className="ops-h2">Shortlisted? Here&apos;s what to do</h2>
            <ol className="ops-steps" style={{ marginTop: 12 }}>
              <li>
                Open the <Link className="ops-link" href="/portal">participant portal</Link> and log in with the email you registered with and the participant password from your invitation email.
              </li>
              <li>Pay your entry fee of ₹{data.config?.fee_inr ?? 300} through the official college payment link in the portal. Your details are filled in for you.</li>
              <li>Paste your transaction ID back into the portal.</li>
              <li>Once the organisers match it with the college&apos;s payment records, your personal entry pass unlocks.</li>
            </ol>
            {data.config?.payment_deadline && (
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
                <code>{t.code}</code>
                <div>
                  <b>{t.name}</b>
                  {t.track && <div className="ops-small">{t.track}</div>}
                </div>
              </div>
            ))}
          </div>
          {filter(data.shortlisted).length === 0 && <div className="ops-empty">No team matches “{q}”.</div>}

          {data.waitlist.length > 0 && (
            <section style={{ marginTop: 40 }}>
              <h2 className="ops-h2">Waitlist</h2>
              <p className="ops-muted" style={{ marginBottom: 14 }}>
                If a shortlisted team doesn&apos;t complete payment by the deadline, we&apos;ll contact these teams in order.
              </p>
              <div className="ops-results">
                {filter(data.waitlist).map((t) => (
                  <div className="ops-result" key={t.code}>
                    <code>{t.code}</code>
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
