"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";
import { Notice, type Can } from "./shared";

type Stats = {
  teams: { shortlisted: number; waitlist: number; withdrawn: number; fully_paid: number };
  members: { total: number; unpaid: number; pending: number; verified: number; rejected: number; invited: number; logged_in: number };
  collected_inr: number;
  expected_inr: number;
  receipts: number;
  checked_in: number;
  passes: number;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

type Cfg = { config: { results_published: boolean; results_live: boolean } };

export default function OverviewTab({ go, can }: { go: (tab: string) => void; can: Can }) {
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const [published, setPublished] = useState<boolean | null>(null);
  const [live, setLive] = useState(false);

  const applyCfg = useCallback((r: Cfg) => {
    setPublished(r.config.results_published);
    setLive(r.config.results_live);
  }, []);

  useEffect(() => {
    if (can(null)) api<Cfg>("admin/config").then(applyCfg).catch(() => undefined);
  }, [can, applyCfg]);

  const togglePublish = async () => {
    const next = !published;
    if (!window.confirm(next ? "Publish the results? They stay locked for the public until 5 Jan 2027, 5:00 PM, then teams can check them on the home page." : "Hide the results? Teams won't be able to check them. Shortlisted members can still log in.")) return;
    try {
      const r = await api<Cfg>("admin/config", { method: "PATCH", body: { results_published: next } });
      applyCfg(r);
      setMsg(next ? (r.config.results_live ? "Results are live. Teams can check them on the home page (hacksprint.tech/#results)." : "Results published. They go live automatically on 5 Jan 2027 at 5:00 PM. Test the reveal under Result reveal preview.") : "Results hidden.");
    } catch (e) {
      setError(errorText(e));
    }
  };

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
    let total = 0;
    try {
      for (let round = 0; round < 30; round++) {
        const r = await api<{ sent: number; failed: number; remaining: number }>("admin/invites", { body: { scope: "uninvited" } });
        total += r.sent;
        setMsg(`Sent ${total} so far…`);
        if (r.remaining === 0 || r.sent === 0) break;
      }
      setMsg(`Invitations sent to ${total} member(s).`);
    } catch (e) {
      setError(`${errorText(e)} (${total} sent before the error)`);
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

      {published !== null && (
        <div className={`ops-card ${published ? "" : "ops-card--accent"}`} style={{ marginBottom: 18, display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <h2 className="ops-h2">Results are {live ? "live" : published ? "published, locked until 5 Jan, 5:00 PM" : "not published yet"}</h2>
            <p className="ops-small">
              {live
                ? "Teams can check their result on the home page."
                : published
                  ? "Nobody outside the console can see them yet. At 5 Jan 2027, 5:00 PM they unlock on the home page automatically. Shortlisted members can already log in."
                  : "Import the shortlist under Teams & members, check it, then publish. The public sees nothing before 5 Jan 2027, 5:00 PM either way. Shortlisted members can already log in."}
            </p>
          </div>
          <div className="ops-actions">
            {live && (
              <a className="ops-btn ops-btn--sm" href="/results" target="_blank" rel="noopener noreferrer">
                View /results ↗
              </a>
            )}
            <button className={`ops-btn ${published ? "ops-btn--danger" : "ops-btn--primary"}`} onClick={togglePublish}>
              {published ? "Hide results" : "Publish results"}
            </button>
          </div>
        </div>
      )}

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
            <dt>Logged in</dt><dd>{s.members.logged_in} / {s.members.total}</dd>
            <dt>College list</dt><dd>{s.receipts} payments imported</dd>
            <dt>Passes</dt><dd>{s.passes} issued · {s.checked_in} checked in</dd>
          </dl>
          <div className="ops-actions" style={{ marginTop: 18 }}>
            {can("payments") && <button className="ops-btn ops-btn--primary" onClick={() => go("payments")}>Verify payments ({s.members.pending})</button>}
            {can("emails") && (
              <button className="ops-btn" onClick={sendInvites} disabled={sending || s.members.invited >= s.members.total}>
                {sending ? "Sending…" : "Email invitations"}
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
      </div>
    </>
  );
}
