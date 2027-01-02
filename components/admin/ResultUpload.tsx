"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/api";
import { Modal, Notice } from "./shared";

export default function ResultUpload({ onImported }: { onImported: () => void }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <div className="ops-form">
      <b>Manage the announcement list</b>
      <p className="ops-small">Enter Team ID, Team Name and College Name in announcement order. Importing replaces the public shortlist and updates live results immediately. Add members later under Teams &amp; members.</p>
      <div className="ops-actions">
        <button type="button" className="ops-btn" onClick={() => setAdding(true)}>+ Add one team</button>
        <a className="ops-btn" href="/api/admin/teams/template.xlsx?results=1">Download shortlist template</a>
        <button className="ops-btn ops-btn--primary" onClick={() => setOpen(true)}>Upload filled template</button>
      </div>
      {message && <Notice kind="ok" onClose={() => setMessage("")}>{message}</Notice>}
      {adding && <AddTeam onClose={() => setAdding(false)} onAdded={(name) => {
        setAdding(false);
        setMessage(`Added ${name} to the shortlist.`);
        onImported();
      }} />}
      {open && <ImportModal results onClose={() => setOpen(false)} onDone={(text) => {
        setOpen(false);
        setMessage(text);
        onImported();
      }} />}
    </div>
  );
}

function AddTeam({ onClose, onAdded }: { onClose: () => void; onAdded: (name: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title="Add one shortlisted team" onClose={onClose}>
      <form className="ops-form" onSubmit={async (event) => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        setError("");
        try {
          const { team } = await api<{ team: { name: string } }>("admin/teams", {
            body: { ...fields, announcement: true },
          });
          onAdded(team.name);
        } catch (err) {
          setError(errorText(err));
          setBusy(false);
        }
      }}>
        <label className="ops-field">Team ID<input className="ops-input" name="code" required maxLength={16} /></label>
        <label className="ops-field">Team name<input className="ops-input" name="name" required minLength={2} maxLength={80} /></label>
        <label className="ops-field">College name<input className="ops-input" name="college" required maxLength={120} /></label>
        <p className="ops-small">This team will appear at the end of the shortlist. Live results update immediately.</p>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="ops-actions">
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--primary" disabled={busy}>{busy ? "Adding..." : "Add team"}</button>
        </div>
      </form>
    </Modal>
  );
}

type ImportResult = { dry_run: boolean; committed: boolean; teams: number; members: number; errors: string[]; preview: { code: string; name: string; college?: string; status?: string; members?: string[] }[] };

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
      if (r.committed) onDone(results ? `Shortlist updated with ${r.teams} teams.` : `Imported ${r.teams} teams with ${r.members} members.`);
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
    <Modal title={results ? "Import announcement list" : "Import team members"} onClose={onClose} wide>
      <div className="ops-form ops-import">
        <div className="ops-alert">
          {results
            ? "Use exactly three columns. Team ID, Team Name and College Name are required for each shortlisted team."
            : "Use the member sheet. Keep the shortlisted team IDs and names unchanged. Enter the lead and other members for each team. Remove rows you plan to fill later."}{" "}
          <a className="ops-link" href={results ? "/api/admin/teams/template.xlsx?results=1" : "/api/admin/teams/template.xlsx"}>Download template (.xlsx)</a>
        </div>
        {results && <p className="ops-small">Import replaces the announcement list. Teams omitted from this sheet keep their records but disappear from the announcement.</p>}
        <input className="ops-input" type="file" disabled={busy} accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] || null); setResult(null); }} />
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        {result && (
          <>
            <div className={`ops-alert ${result.errors.length ? "ops-alert--error" : "ops-alert--ok"}`}>
              {result.errors.length ? `Fix ${result.errors.length} problem(s) in the file and upload again. Nothing was imported.` : results ? `Review ${result.teams} shortlisted teams before importing.` : `Review ${result.members} members across ${result.teams} teams.`}
            </div>
            {result.errors.length > 0 && (
              <ul className="ops-small" style={{ maxHeight: 180, overflow: "auto", paddingLeft: 18 }}>
                {result.errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            )}
            {result.errors.length === 0 && (
              <div className="ops-table-wrap ops-import-list" tabIndex={0} aria-label="Teams to import">
                <table className="ops-table ops-table--cards">
                  <thead><tr><th>Team ID</th><th>Team Name</th><th>{results ? "College Name" : "Members"}</th></tr></thead>
                  <tbody>{result.preview.map((p) => (
                    <tr key={p.name}>
                      <td data-label="Team ID"><code>{p.code}</code></td>
                      <td data-label="Team Name">{p.name}</td>
                      <td data-label={results ? "College Name" : "Members"}>{results ? p.college : p.members?.join(", ")}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </>
        )}
        <div className="ops-actions ops-import-actions">
          <button className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn" disabled={!file || busy} onClick={() => send(true)}>{busy ? "Checking…" : "Check file"}</button>
          <button className="ops-btn ops-btn--primary" disabled={!file || busy || !result || result.errors.length > 0} onClick={() => send(false)}>Import</button>
        </div>
      </div>
    </Modal>
  );
}
