"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Notice } from "./shared";

type Entry = { id: number; at: string; actor: string; action: string; target: string; detail: Record<string, unknown>; ip: string };

export default function AuditTab() {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (query: string) => {
    try {
      setRows((await api<{ entries: Entry[] }>(`admin/audit?q=${encodeURIComponent(query)}`)).entries);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(q), 300);
    return () => clearTimeout(t);
  }, [q, load]);

  return (
    <>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      <div className="ops-toolbar">
        <input className="ops-input" placeholder="Filter by person, action or target (e.g. payment_verify, arun@…)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter" />
        <button className="ops-btn" onClick={() => load(q)}>↻</button>
        <button className="ops-btn" onClick={() => setQ("certificate")} aria-pressed={q === "certificate"}>Certificates</button>
        {q && <button className="ops-btn" onClick={() => setQ("")}>Clear filter</button>}
      </div>
      <p className="ops-small" style={{ marginBottom: 12 }}>Every login, payment decision, edit, check-in and certificate generation is recorded here (latest 400). Certificate entries include repeat requests. Entries can&apos;t be edited or deleted from the console.</p>
      {!rows ? <div className="ops-spinner" /> : (
        <div className="ops-table-wrap">
          <table className="ops-table ops-table--cards">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="When" className="ops-small" style={{ whiteSpace: "nowrap" }}>{formatDate(r.at)}</td>
                  <td data-label="Who" className="ops-small">{r.actor}</td>
                  <td data-label="Action" className="ops-mono" style={{ fontSize: "0.78rem" }}>{r.action}</td>
                  <td data-label="Target" className="ops-small">{r.target}</td>
                  <td data-label="Details" className="ops-small ops-mono" style={{ maxWidth: 340, wordBreak: "break-word" }}>{Object.keys(r.detail || {}).length ? JSON.stringify(r.detail) : ""}</td>
                  <td data-label="IP" className="ops-small">{r.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <div className="ops-empty">No activity yet.</div>}
        </div>
      )}
    </>
  );
}
