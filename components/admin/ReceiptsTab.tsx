"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Modal, Notice } from "./shared";

type Receipt = {
  id: number;
  payment_id: string;
  amount: string | null;
  status: string;
  status_ok: boolean;
  payer_name: string;
  email: string;
  phone: string;
  paid_at: string;
  source: string;
  imported_at: string;
  claimed_by: { member: string; email: string; team: string; status: string } | null;
};

export default function ReceiptsTab() {
  const [rows, setRows] = useState<Receipt[] | null>(null);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "unclaimed" | "claimed">("all");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ receipts: Receipt[] }>("admin/receipts")
        .then((r) => setRows(r.receipts))
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    setErrors([]);
    const form = new FormData();
    form.append("file", file);
    try {
      const r = await api<{ created: number; updated: number; errors: string[] }>("admin/receipts/import", { form });
      setMsg(`Imported ${file.name}: ${r.created} new, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} rows skipped` : ""}.`);
      setErrors(r.errors);
      setFile(null);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (r: Receipt) => {
    if (!window.confirm(`Delete ${r.payment_id} from the college list?`)) return;
    try {
      await api(`admin/receipts/${r.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows || []).filter((r) => {
      if (only === "claimed" && !r.claimed_by) return false;
      if (only === "unclaimed" && r.claimed_by) return false;
      return !needle || `${r.payment_id} ${r.payer_name} ${r.email} ${r.phone}`.toLowerCase().includes(needle);
    });
  }, [rows, q, only]);

  const unclaimed = rows?.filter((r) => !r.claimed_by).length || 0;

  return (
    <>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      {errors.length > 0 && (
        <Notice kind="warn" onClose={() => setErrors([])}>
          <b>Skipped rows:</b>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{errors.slice(0, 30).map((e, i) => <li key={i}>{e}</li>)}</ul>
        </Notice>
      )}

      <div className="ops-card" style={{ marginBottom: 18 }}>
        <h2 className="ops-h2">Upload the college&apos;s payment report</h2>
        <p className="ops-muted" style={{ margin: "6px 0 12px" }}>
          CSV or Excel from the accounts office / Razorpay dashboard. We read the payment ID, amount, status, email and phone columns automatically. Uploading a newer report updates existing rows, so do it as often as you like.
        </p>
        <div className="ops-toolbar" style={{ marginBottom: 0 }}>
          <input className="ops-input" type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <button className="ops-btn ops-btn--primary" disabled={!file || busy} onClick={upload}>{busy ? "Uploading…" : "Upload"}</button>
          <button className="ops-btn" onClick={() => setAdding(true)}>+ Add one manually</button>
        </div>
      </div>

      <div className="ops-toolbar">
        <input className="ops-input" placeholder="Search payment ID, payer, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="ops-select" value={only} onChange={(e) => setOnly(e.target.value as typeof only)} aria-label="Filter">
          <option value="all">All ({rows?.length || 0})</option>
          <option value="unclaimed">Not claimed by anyone ({unclaimed})</option>
          <option value="claimed">Claimed</option>
        </select>
        <button className="ops-btn" onClick={load}>↻</button>
      </div>
      <p className="ops-small" style={{ marginBottom: 12 }}>
        “Not claimed” = money received, but no participant has submitted this ID yet. Use it to chase people who paid but didn&apos;t come back to the portal.
      </p>

      {!rows ? <div className="ops-spinner" /> : (
        <div className="ops-table-wrap">
          <table className="ops-table ops-table--cards">
            <thead>
              <tr><th>Payment ID</th><th className="num">Amount</th><th>Status</th><th>Payer</th><th>Paid at</th><th>Claimed by</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td data-label="Payment ID" className="ops-mono" style={{ userSelect: "all" }}>{r.payment_id}<div className="ops-small">{r.source} · {formatDate(r.imported_at)}</div></td>
                  <td data-label="Amount" className="num">{r.amount ?? "—"}</td>
                  <td data-label="Status" style={{ color: r.status_ok ? "#4ade80" : "#ff7a70" }}>{r.status || "listed"}</td>
                  <td data-label="Payer" className="ops-small">{r.payer_name}<br />{r.email}<br />{r.phone}</td>
                  <td data-label="Paid at" className="ops-small">{r.paid_at || "—"}</td>
                  <td data-label="Claimed by" className="ops-small">
                    {r.claimed_by ? <>{r.claimed_by.member} · {r.claimed_by.team}<br /><span className={`ops-badge ops-badge--${r.claimed_by.status}`}>{r.claimed_by.status}</span></> : <span style={{ color: "#ffd34d" }}>Not claimed</span>}
                  </td>
                  <td data-label="Actions"><button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => remove(r)} aria-label={`Delete ${r.payment_id}`}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <div className="ops-empty">No payments imported yet.</div>}
        </div>
      )}

      {adding && <AddReceipt onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setMsg("Added."); load(); }} />}
    </>
  );
}

function AddReceipt({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ payment_id: "", amount: "500", status: "captured", payer_name: "", email: "", phone: "", paid_at: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("admin/receipts", { body: f });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title="Add a payment from the college list" onClose={onClose}>
      <form className="ops-form" onSubmit={submit}>
        <label className="ops-field"><span>Payment ID</span><input className="ops-input ops-mono" required value={f.payment_id} onChange={set("payment_id")} /></label>
        <div className="ops-row">
          <label className="ops-field"><span>Amount ₹</span><input className="ops-input" value={f.amount} onChange={set("amount")} /></label>
          <label className="ops-field"><span>Status</span><input className="ops-input" value={f.status} onChange={set("status")} /></label>
        </div>
        <div className="ops-row">
          <label className="ops-field"><span>Payer name</span><input className="ops-input" value={f.payer_name} onChange={set("payer_name")} /></label>
          <label className="ops-field"><span>Email</span><input className="ops-input" value={f.email} onChange={set("email")} /></label>
          <label className="ops-field"><span>Phone</span><input className="ops-input" value={f.phone} onChange={set("phone")} /></label>
        </div>
        <label className="ops-field"><span>Paid at</span><input className="ops-input" value={f.paid_at} onChange={set("paid_at")} placeholder="e.g. 15 Dec 2026 14:20" /></label>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--primary" disabled={busy}>Add</button>
        </div>
      </form>
    </Modal>
  );
}
