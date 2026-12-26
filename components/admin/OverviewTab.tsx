"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";
import MailCard from "./MailCard";
import ResultsCard from "./ResultsCard";
import { Notice, type Can } from "./shared";

type Stats = {
  teams: { shortlisted: number; waitlist: number; withdrawn: number; fully_paid: number };
  members: { total: number; unpaid: number; pending: number; verified: number; rejected: number; invited: number; logged_in: number; account_ready: number };
  changes_waiting: number;
  collected_inr: number;
  expected_inr: number;
  receipts: number;
  checked_in: number;
  passes: number;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export default function OverviewTab({ go, can }: { go: (tab: string) => void; can: Can }) {
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(() => {
    api<Stats>("admin/stats").then(setS).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  const sendInvites = async () => {
    if (!s) return;
    const n = s.members.total - s.members.invited;
    if (!window.confirm(`Email the shortlist invitation to ${n} member(s) who haven't been emailed yet?`)) return;
    setSending(true);
    setError("");
    try {
      const r = await api<{ queued: number }>("admin/invites", { body: { scope: "uninvited" } });
      setMsg(`${r.queued} invitation(s) queued. They go out in the background: you can close this page.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSending(false);
      load();
    }
  };

  if (error && !s) return <Notice kind="error">{error}</Notice>;
  if (!s) return <div className="ops-spinner" />;

  const pct = s.expected_inr ? Math.round((s.collected_inr / s.expected_inr) * 100) : 0;
  return (
    <>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}

      {can(null) && s.changes_waiting > 0 && (
        <Notice kind="warn">
          {s.changes_waiting} member change(s) from team leads are waiting for your review.{" "}
          <button className="ops-link" onClick={() => go("changes")}>Review them</button>
        </Notice>
      )}
      {can(null) && <ResultsCard onTeamsAdded={load} />}

      <div className="ops-grid ops-grid--stats" style={{ marginBottom: 18 }}>
        <div className="ops-stat"><b>{s.teams.shortlisted}</b><span>Shortlisted teams</span></div>
        <div className="ops-stat ops-stat--good"><b>{s.teams.fully_paid}</b><span>Teams fully paid</span></div>
        <div className="ops-stat"><b>{s.members.total}</b><span>Participants</span></div>
        <div className="ops-stat ops-stat--good"><b>{s.members.verified}</b><span>Verified payments</span></div>
        <div className="ops-stat ops-stat--warn"><b>{s.members.pending}</b><span>Waiting for you</span></div>
        <div className="ops-stat ops-stat--bad"><b>{s.members.rejected}</b><span>Rejected</span></div>
        <div className="ops-stat"><b>{s.members.unpaid}</b><span>Not paid yet</span></div>
        <div className="ops-stat"><b>{s.teams.waitlist}</b><span>Waitlist teams</span></div>
      </div>

      <div className="ops-grid ops-grid--2">
        <div className="ops-card">
          <h2 className="ops-h2">Collection</h2>
          <p className="ops-muted" style={{ margin: "6px 0 12px" }}>
            {inr(s.collected_inr)} verified of {inr(s.expected_inr)} expected ({pct}%)
          </p>
          <div className="ops-progress"><i style={{ width: `${pct}%` }} /></div>
          <dl className="ops-kv" style={{ marginTop: 16 }}>
            <dt>Invited</dt><dd>{s.members.invited} / {s.members.total}</dd>
            <dt>Verified</dt><dd>{s.members.account_ready} / {s.members.total} verified their email and set a password</dd>
            <dt>Logged in</dt><dd>{s.members.logged_in} / {s.members.total}</dd>
            <dt>College list</dt><dd>{s.receipts} payments imported</dd>
            <dt>Passes</dt><dd>{s.passes} issued · {s.checked_in} checked in</dd>
          </dl>
          <div className="ops-actions" style={{ marginTop: 18 }}>
            {can("payments") && <button className="ops-btn ops-btn--primary" onClick={() => go("payments")}>Verify payments ({s.members.pending})</button>}
            {can("emails") && (
              <button className="ops-btn" onClick={sendInvites} disabled={sending || s.members.invited >= s.members.total}>
                {sending ? "Queueing…" : "Email invitations"}
              </button>
            )}
            {can("export") && <a className="ops-btn" href="/api/admin/export/members.csv">Export CSV</a>}
            <button className="ops-btn" onClick={load}>↻ Refresh</button>
          </div>
        </div>

        <div className="ops-card">
          <h2 className="ops-h2">Daily routine</h2>
          <ol className="ops-steps" style={{ marginTop: 12 }}>
            <li>Get the latest payment report (CSV / Excel) from the college accounts office.</li>
            <li>Upload it under <button className="ops-link" onClick={() => go("receipts")}>College payment list</button>. Re-uploading the same report is safe.</li>
            <li>Open <button className="ops-link" onClick={() => go("payments")}>Verify payments</button>. Rows marked <b>Exact match</b> have the right ID, amount and status in the college list.</li>
            <li>Verify the matches (one by one or in bulk). Reject IDs that aren&apos;t on the list after 24 hours, with a clear reason.</li>
            <li>Verified members get their pass by email automatically.</li>
          </ol>
        </div>
        {can("emails") && <MailCard refreshKey={s} />}
      </div>
    </>
  );
}
