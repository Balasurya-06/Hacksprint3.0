"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/api";
import { Modal, Notice } from "./shared";

export default function ResultUpload({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <div className="ops-form">
      <b>Upload the announcement list</b>
      <p className="ops-small">Fill in Team ID and Team Name in announcement order. Member details are optional. New teams are added to the current list. Live results update immediately.</p>
      <div className="ops-actions">
        <a className="ops-btn" href="/api/admin/teams/template.xlsx?results=1">Download Excel template</a>
        <button className="ops-btn ops-btn--primary" onClick={() => setOpen(true)}>Upload filled template</button>
      </div>
      {message && <Notice kind="ok" onClose={() => setMessage("")}>{message}</Notice>}
      {open && <ImportModal results onClose={() => setOpen(false)} onDone={(text) => {
        setOpen(false);
        setMessage(text);
        onImported();
      }} />}
    </div>
  );
}

type ImportResult = { dry_run: boolean; committed: boolean; teams: number; members: number; errors: string[]; preview: { code: string; name: string; status: string; members: string[] }[] };

export function ImportModal({ onClose, onDone, results = false }: { results?: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (dry: boolean) => {
    if (!file) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", file);
    if (results) form.append("results", "1");
    if (dry) form.append("dry_run", "1");
    try {
      const r = await api<ImportResult>("admin/teams/import", { form });
      if (r.committed) onDone(`Imported ${r.teams} teams with ${r.members} members.`);
      else setResult(r);
    } catch (e) {
      const data = (e as { data?: ImportResult }).data;
      if (data && Array.isArray(data.errors)) setResult(data);
      else setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Import shortlisted teams" onClose={onClose} wide>
      <div className="ops-form">
        <div className="ops-alert">
          <b>Use the Excel template:</b> enter Team ID and Team Name for results only. For portal access, add College, Track, Team Status, Lead Name / Email / Phone, and Member 2–5 Name / Email / Phone.{" "}
          <a className="ops-link" href={results ? "/api/admin/teams/template.xlsx?results=1" : "/api/admin/teams/template.xlsx"}>Download template (.xlsx)</a>
        </div>
        <p className="ops-small">
          Only teams with status <b>shortlisted</b> (or empty) can log in and pay. They can log in as soon as you add them, even before the results are published. Use <b>waitlist</b> for reserve teams. A file with one row per member (Team Name, Member Name, Email, Phone, Role = Lead, College) also works. Check the file first: nothing is saved if any row has a problem.
        </p>
        <input className="ops-input" type="file" disabled={busy} accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] || null); setResult(null); }} />
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        {result && (
          <>
            <div className={`ops-alert ${result.errors.length ? "ops-alert--error" : "ops-alert--ok"}`}>
              {result.errors.length ? `Fix ${result.errors.length} problem(s) in the file and upload again. Nothing was imported.` : `Ready: ${result.teams} teams, ${result.members} members. Nothing is saved until you click Import.`}
            </div>
            {result.errors.length > 0 && (
              <ul className="ops-small" style={{ maxHeight: 180, overflow: "auto", paddingLeft: 18 }}>
                {result.errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            )}
            {result.errors.length === 0 && (
              <div className="ops-table-wrap" style={{ maxHeight: 260, overflow: "auto" }}>
                <table className="ops-table ops-table--cards">
                  <thead><tr><th>Team</th><th>Status</th><th>Members</th></tr></thead>
                  <tbody>{result.preview.map((p) => <tr key={p.name}><td data-label="Team"><code>{p.code}</code> {p.name}</td><td data-label="Status">{p.status}</td><td data-label="Members" className="ops-small">{p.members.join(", ")}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </>
        )}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn" disabled={!file || busy} onClick={() => send(true)}>{busy ? "Checking…" : "Check file"}</button>
          <button className="ops-btn ops-btn--primary" disabled={!file || busy || !result || result.errors.length > 0} onClick={() => send(false)}>Import</button>
        </div>
      </div>
    </Modal>
  );
}
