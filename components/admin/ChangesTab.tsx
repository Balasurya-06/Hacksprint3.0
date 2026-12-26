"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { ChangeList, type MemberChange } from "@/components/portal/TeamPanel";
import { Modal, Notice, PayBadge, type PayStatus } from "./shared";

type Row = MemberChange & {
  team: { id: number; code: string; name: string };
  payment_status: PayStatus | null;
  requested_by: string | null;
  reviewed_by: string | null;
};
type Action = "approve" | "reject";

const BADGE: Record<Row["status"], string> = { pending: "pending", approved: "verified", rejected: "rejected", cancelled: "unpaid" };

export default function ChangesTab() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [deciding, setDeciding] = useState<{ row: Row; action: Action } | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ changes: Row[] }>("admin/changes")
        .then((r) => setRows(r.changes))
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const waiting = (rows || []).filter((r) => r.status === "pending");
  const decided = (rows || []).filter((r) => r.status !== "pending");

  return (
    <>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      {!rows && !error && <div className="ops-spinner" />}
      {rows && (
        <>
          <h2 className="ops-h2" style={{ marginBottom: 12 }}>Waiting for you ({waiting.length})</h2>
          {waiting.length === 0 && <div className="ops-empty">No requests waiting.</div>}
          {waiting.map((r) => (
            <div className="ops-card" key={r.id}>
              <div className="ops-card-head">
                <div>
                  <b>{r.kind === "remove" ? "Remove" : "Edit"} {r.before.name}</b>{" "}
                  {r.payment_status && <PayBadge status={r.payment_status} />}
                  <div className="ops-small">
                    <span className="ops-mono">{r.team.code}</span> {r.team.name} · asked by {r.requested_by || "a former lead"} · {formatDate(r.created_at)}
                  </div>
                </div>
                <div className="ops-actions">
                  <button className="ops-btn ops-btn--sm ops-btn--good" onClick={() => setDeciding({ row: r, action: "approve" })}>Approve</button>
                  <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => setDeciding({ row: r, action: "reject" })}>Reject</button>
                </div>
              </div>
              {r.kind === "edit" ? <ChangeList before={r.before} after={r.after} /> : <p className="ops-small">{r.before.email} · {r.before.phone || "no phone"}</p>}
              <p style={{ margin: "8px 0 0" }}>Reason: {r.reason || "none given"}</p>
            </div>
          ))}

          {decided.length > 0 && (
            <>
              <h2 className="ops-h2" style={{ margin: "28px 0 12px" }}>Decided</h2>
              <div className="ops-table-wrap">
                <table className="ops-table ops-table--cards">
                  <thead><tr><th>Request</th><th>Team</th><th>Decision</th></tr></thead>
                  <tbody>
                    {decided.map((r) => (
                      <tr key={r.id}>
                        <td data-label="Request">
                          <div>
                            {r.kind === "remove" ? "Remove" : "Edit"} <b>{r.before.name}</b>
                            {r.kind === "edit" && <ChangeList before={r.before} after={r.after} />}
                          </div>
                        </td>
                        <td data-label="Team"><span className="ops-mono">{r.team.code}</span> {r.team.name}</td>
                        <td data-label="Decision">
                          <span className={`ops-badge ops-badge--${BADGE[r.status]}`}>{r.status}</span>
                          <div className="ops-small">{r.reviewed_by ? `@${r.reviewed_by} · ` : ""}{formatDate(r.reviewed_at)}{r.review_note && ` · ${r.review_note}`}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      {deciding && (
        <DecideModal
          {...deciding}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setMsg(`${deciding.action === "approve" ? "Approved" : "Rejected"}. The team lead has been emailed.`);
            setDeciding(null);
            load();
          }}
        />
      )}
    </>
  );
}

function DecideModal({ row, action, onClose, onDone }: { row: Row; action: Action; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const approve = action === "approve";
  const newEmail = row.kind === "edit" && row.after.email !== undefined;
  const paid = row.payment_status === "pending" || row.payment_status === "verified";

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`admin/changes/${row.id}/${action}`, { body: { note } });
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={`${approve ? "Approve" : "Reject"} this request?`} onClose={onClose}>
      <form className="ops-form" onSubmit={send}>
        <p style={{ margin: 0 }}>
          <b>{row.kind === "remove" ? "Remove" : "Edit"} {row.before.name}</b> in {row.team.name} ({row.team.code})
        </p>
        {row.kind === "edit" && <ChangeList before={row.before} after={row.after} />}
        {approve && row.kind === "remove" && <div className="ops-alert ops-alert--warn">This person is deleted from the team and can&apos;t log in any more. This can&apos;t be undone.</div>}
        {approve && newEmail && (
          <div className="ops-alert ops-alert--warn">
            The email changes, so this seat goes to whoever owns the new address. The current person is logged out, their medical note is erased, and any old entry pass stops working.
            {paid && <> <b>The payment already made stays with the seat.</b></>}
          </div>
        )}
        <label className="ops-field">
          <span>{approve ? "Note to the team lead (optional)" : "Reason (sent to the team lead)"}</span>
          <input className="ops-input" required={!approve} minLength={approve ? undefined : 3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className={`ops-btn ${approve ? "ops-btn--good" : "ops-btn--danger"}`} disabled={busy}>{busy ? "Saving…" : approve ? "Yes, approve" : "Reject"}</button>
        </div>
      </form>
    </Modal>
  );
}
