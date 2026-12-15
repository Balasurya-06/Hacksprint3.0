"use client";

import { useEffect, useMemo, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Notice } from "./shared";

type Note = { member_id: number; name: string; phone: string; email: string; team_code: string; team_name: string; note: string; updated_at: string | null };

export default function MedicalTab() {
  const [rows, setRows] = useState<Note[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ notes: Note[] }>("admin/medical").then((r) => setRows(r.notes)).catch((e) => setError(errorText(e)));
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows || []).filter((r) => !needle || `${r.name} ${r.team_code} ${r.team_name} ${r.note}`.toLowerCase().includes(needle));
  }, [rows, q]);

  return (
    <>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      <div className="ops-alert ops-alert--warn" style={{ marginBottom: 14 }}>
        This is private health information. Use it only to keep participants safe at the event, and don&apos;t share screenshots outside the medical / organising team.
      </div>
      <div className="ops-toolbar">
        <input className="ops-input" placeholder="Search name, team or condition…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <span className="ops-small">{rows?.length ?? 0} participants shared a note</span>
      </div>
      {!rows ? <div className="ops-spinner" /> : (
        <div className="ops-table-wrap">
          <table className="ops-table ops-table--cards">
            <thead><tr><th>Participant</th><th>Team</th><th>Note</th><th>Contact</th><th>Updated</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.member_id}>
                  <td data-label="Participant"><b>{r.name}</b></td>
                  <td data-label="Team"><span className="ops-mono">{r.team_code}</span><div className="ops-small">{r.team_name}</div></td>
                  <td data-label="Note" style={{ whiteSpace: "pre-line", maxWidth: 420 }}>{r.note}</td>
                  <td data-label="Contact" className="ops-small"><a className="ops-link" href={`tel:${r.phone}`}>{r.phone}</a><br />{r.email}</td>
                  <td data-label="Updated" className="ops-small">{formatDate(r.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <div className="ops-empty">No notes yet.</div>}
        </div>
      )}
    </>
  );
}
