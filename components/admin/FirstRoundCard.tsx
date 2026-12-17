"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";
import { Notice } from "./shared";

type Counts = { total: number; issued: number };
const PAGE = "https://www.hacksprint.tech/certificate";

/* Round 1 participants: the uploaded list decides who can download a certificate at /certificate. */
export default function FirstRoundCard() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Counts>("admin/first-round").then(setCounts).catch((e) => setError(errorText(e)));
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setMsg("");
    setSkipped([]);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const upload = () =>
    run(async () => {
      if (!file) return;
      const form = new FormData();
      form.append("file", file);
      const r = await api<Counts & { created: number; updated: number; errors: string[] }>("admin/first-round", { form });
      setCounts(r);
      setSkipped(r.errors);
      setMsg(`${r.created} added, ${r.updated} updated.`);
      setFile(null);
    });

  const clear = () => {
    if (!window.confirm("Remove the whole round 1 list? Certificates already downloaded will no longer pass the QR check.")) return;
    run(async () => setCounts(await api<Counts>("admin/first-round", { method: "DELETE" })));
  };

  return (
    <div className="ops-card ops-form" style={{ marginBottom: 22 }}>
      <div>
        <h2 className="ops-h2">Round 1 certificates</h2>
        <p className="ops-small">
          For teams not selected for the final round. Share this page: <a className="ops-link" href="/certificate" target="_blank">{PAGE}</a>. It opens when the results are announced.
        </p>
      </div>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {skipped.length > 0 && (
        <Notice kind="warn" onClose={() => setSkipped([])}>
          <b>Skipped rows</b>
          {skipped.map((s) => <div key={s}>{s}</div>)}
        </Notice>
      )}
      {counts && <p><b>{counts.total}</b> people on the list, <b>{counts.issued}</b> opened their certificate.</p>}
      <label className="ops-field">
        <span>Participant list (.csv or .xlsx)</span>
        <input key={file ? "chosen" : "empty"} className="ops-input" type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </label>
      <p className="ops-small">
        One row per person with the columns Team Name, Name, Email and College, or the same layout as the Teams template. You can upload everyone: shortlisted teams are refused automatically. Upload again to correct a name.
      </p>
      <div className="ops-actions">
        <button className="ops-btn ops-btn--primary" onClick={upload} disabled={busy || !file}>{busy ? "Working…" : file ? `Upload ${file.name}` : "Upload list"}</button>
        {!!counts?.total && <button className="ops-btn ops-btn--danger" onClick={clear} disabled={busy}>Remove list</button>}
      </div>
    </div>
  );
}
