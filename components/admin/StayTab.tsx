"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { STAY_BADGE, STAY_BEFORE, STAY_LABEL, STAY_NIGHTS, STAY_STATUSES, stayNights, type Stay, type StayStatus } from "@/lib/stay";
import { whatsappLink } from "@/lib/contacts";
import { Modal, Notice } from "./shared";

type Row = Stay & { team_code: string; team_name: string; team_status: string };

export default function StayTab() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [show, setShow] = useState<StayStatus | "all">("all");
  const [editing, setEditing] = useState<Row | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ requests: Row[] }>("admin/stay")
        .then((r) => setRows(r.requests))
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => (rows || []).filter((r) => show === "all" || r.status === show), [rows, show]);
  const beds = useMemo(() => {
    const live = (rows || []).filter((r) => r.status !== "declined");
    // Beds needed on each night, e.g. "12 / 8".
    const perNight = (who: "men" | "women") =>
      STAY_NIGHTS.map((night) => live.filter((r) => r.dates.includes(night.date)).reduce((n, r) => n + r[who], 0)).join(" / ");
    return { men: perNight("men"), women: perNight("women") };
  }, [rows]);

  if (!rows) return error ? <Notice kind="error">{error}</Notice> : <div className="ops-spinner" />;
  const count = (s: StayStatus) => rows.filter((r) => r.status === s).length;

  return (
    <>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      <div className="ops-grid ops-grid--stats" style={{ marginBottom: 16 }}>
        <div className={`ops-stat ${count("requested") ? "ops-stat--warn" : ""}`}><b>{count("requested")}</b><span>Waiting for you</span></div>
        <div className="ops-stat"><b>{beds.men}</b><span>Men&apos;s beds (4 / 6 Feb)</span></div>
        <div className="ops-stat"><b>{beds.women}</b><span>Women&apos;s beds (4 / 6 Feb)</span></div>
        <div className="ops-stat ops-stat--good"><b>{count("paid")}</b><span>Teams paid</span></div>
      </div>
      <div className="ops-toolbar">
        <select className="ops-select" value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Show">
          <option value="all">All requests ({rows.length})</option>
          {STAY_STATUSES.map((s) => <option key={s} value={s}>{STAY_LABEL[s]}</option>)}
        </select>
        <button className="ops-btn ops-btn--sm" onClick={load}>↻ Refresh</button>
      </div>
      <div className="ops-table-wrap">
        <table className="ops-table ops-table--cards">
          <thead><tr><th>Team</th><th>People</th><th>Arrival</th><th>Contact</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td data-label="Team"><b>{r.team_name}</b><div className="ops-small ops-mono">{r.team_code}{r.team_status !== "shortlisted" ? ` · ${r.team_status}` : ""}</div></td>
                <td data-label="People">{r.men} men · {r.women} women<div className="ops-small">Night of {stayNights(r.dates)}</div></td>
                <td data-label="Arrival">{r.dates.includes(STAY_BEFORE) ? formatDate(r.arrive_at) : "Already at the event"}{r.note && <div className="ops-small">{r.note}</div>}</td>
                <td data-label="Contact">{r.requested_by || "—"}<div className="ops-small"><a className="ops-link" href={`tel:${r.phone}`}>{r.phone}</a></div></td>
                <td data-label="Status"><span className={`ops-badge ops-badge--${STAY_BADGE[r.status]}`}>{STAY_LABEL[r.status]}</span>{r.reply && <div className="ops-small" style={{ marginTop: 4 }}>{r.reply}</div>}</td>
                <td data-label="Actions">
                  <div className="ops-actions">
                    <button className="ops-btn ops-btn--sm ops-btn--primary" onClick={() => setEditing(r)}>Update</button>
                    <a className="ops-btn ops-btn--sm ops-btn--good" href={whatsappLink(r.phone.slice(-10), `Hi ${r.requested_by || ""}, this is the HackSprint 3.0 team about accommodation for ${r.team_name} (${r.team_code}).`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <div className="ops-empty">No accommodation requests here.</div>}
      </div>
      {editing && (
        <StayModal
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}

function StayModal({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState<StayStatus>(row.status);
  const [reply, setReply] = useState(row.reply);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`admin/stay/${row.id}`, { method: "PATCH", body: { status, reply } });
      onSaved();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Modal title={row.team_name} onClose={onClose}>
      <div className="ops-form">
        <label className="ops-field">
          <span>Status</span>
          <select className="ops-select" value={status} onChange={(e) => setStatus(e.target.value as StayStatus)}>
            {STAY_STATUSES.map((s) => <option key={s} value={s}>{STAY_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="ops-field">
          <span>Message the team sees (optional)</span>
          <textarea className="ops-textarea" maxLength={300} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="e.g. 2 beds in the boys' hostel. We'll WhatsApp you the Razorpay link." />
        </label>
        <p className="ops-small">Send the accommodation payment link only from an official number, not in this message.</p>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <button className="ops-btn ops-btn--primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </Modal>
  );
}
