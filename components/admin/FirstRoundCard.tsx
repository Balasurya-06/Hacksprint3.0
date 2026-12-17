"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Notice } from "./shared";

type Row = { id: number; name: string; team_name: string; code: string; downloaded_at: string };
type Data = { open: boolean; downloaded: number; teams: number; latest: Row[] };
const PAGE = "https://www.hacksprint.tech/certificate";

/* Round 1 certificates are open to anyone at /certificate; this shows who has downloaded one. */
export default function FirstRoundCard({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => api<Data>("admin/first-round").then(setData).catch((e) => setError(errorText(e))), []);
  useEffect(() => {
    load();
  }, [load]);

  const toggle = async () => {
    if (!data) return;
    setError("");
    try {
      const r = await api<{ first_round_open: boolean }>("admin/event", { method: "PATCH", body: { first_round_open: !data.open } });
      setData({ ...data, open: r.first_round_open });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const remove = async (r: Row) => {
    if (!window.confirm(`Remove the certificate of ${r.name} (${r.team_name})? Its QR code will stop working.`)) return;
    try {
      await api(`admin/first-round/${r.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="ops-card ops-form" style={{ marginBottom: 22 }}>
      <div className="ops-card-head">
        <h2 className="ops-h2">Round 1 certificates</h2>
        <button className="ops-btn ops-btn--sm" onClick={load}>↻ Refresh</button>
      </div>
      <p className="ops-small">
        Share this page: <a className="ops-link" href="/certificate" target="_blank">{PAGE}</a>. Anyone can enter a name and team name, so these aren&apos;t checked.
      </p>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      {data && (
        <>
          <div className={`ops-alert ${data.open ? "ops-alert--ok" : "ops-alert--warn"}`}>
            <p style={{ margin: isAdmin ? "0 0 10px" : 0 }}>{data.open ? "Downloads are open. Anyone with the link can get a certificate." : "Downloads are closed. Participants are told to check back soon."}</p>
            {isAdmin && <button className="ops-btn ops-btn--sm" onClick={toggle}>{data.open ? "Close downloads" : "Open downloads"}</button>}
          </div>
          <div className="ops-grid ops-grid--stats">
            <div className="ops-stat ops-stat--good"><b>{data.downloaded}</b><span>Members downloaded</span></div>
            <div className="ops-stat"><b>{data.teams}</b><span>Teams</span></div>
          </div>
          {data.latest.length > 0 && (
            <details>
              <summary className="ops-link" style={{ cursor: "pointer" }}>See who downloaded{data.downloaded > data.latest.length ? ` (latest ${data.latest.length})` : ""}</summary>
              <div className="ops-table-wrap" style={{ marginTop: 12 }}>
                <table className="ops-table ops-table--cards">
                  <thead><tr><th>Name</th><th>Team</th><th>Code</th><th>Downloaded</th>{isAdmin && <th>Actions</th>}</tr></thead>
                  <tbody>
                    {data.latest.map((r) => (
                      <tr key={r.id}>
                        <td data-label="Name"><b>{r.name}</b></td>
                        <td data-label="Team">{r.team_name}</td>
                        <td data-label="Code" className="ops-mono ops-small">{r.code}</td>
                        <td data-label="Downloaded" className="ops-small">{formatDate(r.downloaded_at)}</td>
                        {isAdmin && <td data-label="Actions"><button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => remove(r)}>Remove</button></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
