"use client";

import { FormEvent, Fragment, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { arrivalText, STAY_BEFORE, STAY_NIGHT_INR, stayNights } from "@/lib/stay";
import { Modal, Notice, type Can, type PaymentRow } from "./shared";

type Filter = "pending" | "verified" | "rejected" | "all";
type Only = "all" | "stay" | "exact" | "payer" | "missing";

/* The payment itself is right, but the list has another email than the member's: someone must check who paid. */
const payerToCheck = (r: PaymentRow) => Boolean(r.match.found && r.match.amount_ok && r.match.status_ok && !r.match.email_match);

/* What the payment is for, e.g. "Entry + 4 Feb and 6 Feb (men)". */
const paidFor = (r: PaymentRow) =>
  [r.purpose === "entry" ? "Entry" : "", r.stay_dates.length ? `Stay ${stayNights(r.stay_dates)} (${r.stay_room})` : ""].filter(Boolean).join(" + ");

/* One plain answer: does the college's list agree? */
function CollegeCheck({ row }: { row: PaymentRow }) {
  const m = row.match;
  if (!m.found)
    return (
      <dd className={row.status === "pending" ? "warn" : ""}>
        Not in the list yet
        <small>{row.case_mismatch_with ? `The list has ${row.case_mismatch_with} (different capital letters)` : row.status === "pending" ? "Upload the latest college list, then check again" : ""}</small>
      </dd>
    );
  if (m.exact) return <dd className="ok">✓ Matches</dd>;
  const payer = !m.email_match && (
    <small>
      Payer in list: {[m.payer_name, m.email, m.phone].filter(Boolean).join(", ") || "no details"}
      {m.phone_match ? " (same phone as registered)" : m.typed_match ? " (same as typed with the claim, not as registered)" : ""}
    </small>
  );
  if (payerToCheck(row))
    return (
      <dd className={row.status === "pending" ? "warn" : ""}>
        Check who paid
        {payer}
      </dd>
    );
  return (
    <dd className="bad">
      {!m.status_ok ? `Payment ${m.status || "not successful"}` : m.nights_paid != null ? `Paid for ${m.nights_paid || "no"} night${m.nights_paid === 1 ? "" : "s"}, chose ${row.stay_dates.length}` : m.amount == null ? "No amount in the list" : "Wrong amount"}
      <small>{m.amount == null ? "Should be" : `Paid ₹${Number(m.amount)}, should be`} ₹{row.amount_inr}</small>
      {payer}
    </dd>
  );
}

function PaymentCard({ row: r, children }: { row: PaymentRow; children: ReactNode }) {
  const more: [string, string | null | undefined][] = [
    ["Email", r.member.email],
    ["Phone", r.member.phone],
    ["Name on payment", r.payer.payer_name],
    ["College", r.payer.college],
    ["Department", r.payer.department],
    ["Team typed", r.payer.team_name],
    ["Email typed", r.payer.email],
    ["Phone typed", [r.payer.phone, r.payer.phone2].filter(Boolean).join(", ")],
    ["Submitted", formatDate(r.created_at)],
    ["Checked by", r.reviewed_by && `${r.reviewed_by}${r.reviewed_at ? `, ${formatDate(r.reviewed_at)}` : ""}`],
    ["Note", [r.payer_note, r.admin_note, r.recorded_by_admin && "Recorded by organiser"].filter(Boolean).join(" · ")],
  ];
  return (
    <article className="ops-pay">
      <div className="ops-pay-top">
        <div>
          <h3>{r.member.name}</h3>
          <p>{r.team.name} · {r.team.code}{r.member.is_leader ? " · Team lead" : ""}</p>
        </div>
        <div className="ops-pay-sum">
          <strong>₹{r.amount_inr}</strong>
          <span className={`ops-badge ops-badge--${r.status}`}>{r.status}</span>
        </div>
      </div>
      <dl className="ops-pay-facts">
        <div>
          <dt>Accommodation</dt>
          {r.stay_dates.length ? (
            <dd>
              <b>{stayNights(r.stay_dates)}</b> · {r.stay_room === "women" ? "Women" : "Men"}
              {r.stay_dates.includes(STAY_BEFORE) && <small>Reaches on 4 Feb: {r.stay_arrival ? arrivalText(r.stay_arrival) : "time not given"}</small>}
            </dd>
          ) : (
            <dd>Not needed</dd>
          )}
        </div>
        <div>
          <dt>Payment ID</dt>
          <dd>
            <span className="ops-mono" style={{ userSelect: "all" }}>{r.transaction_id}</span>
            {r.paid_on && <small>Paid on {formatDate(r.paid_on, false)}</small>}
          </dd>
        </div>
        <div>
          <dt>College list</dt>
          <CollegeCheck row={r} />
        </div>
      </dl>
      {r.reject_reason && <p className="ops-alert ops-alert--error" style={{ margin: "0 0 14px" }}>{r.reject_reason}</p>}
      <div className="ops-pay-foot">
        <details>
          <summary className="ops-link">Contact and all details</summary>
          <dl className="ops-kv">
            {more.filter(([, v]) => v).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
          </dl>
        </details>
        <div className="ops-actions">{children}</div>
      </div>
    </article>
  );
}

const searchText = (r: PaymentRow) =>
  `${r.transaction_id} ${r.payer_note} ${Object.values(r.payer).join(" ")} ${r.member.name} ${r.member.email} ${r.member.phone} ${r.team.code} ${r.team.name}`.toLowerCase();

export default function PaymentsTab({ can }: { can: Can }) {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [only, setOnly] = useState<Only>("all");
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejecting, setRejecting] = useState<PaymentRow | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(
    () =>
      api<{ payments: PaymentRow[] }>("admin/payments")
        .then((r) => setRows(r.payments))
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c = { pending: 0, verified: 0, rejected: 0, all: rows?.length || 0, exact: 0 };
    rows?.forEach((r) => {
      c[r.status]++;
      if (r.status === "pending" && r.match.exact) c.exact++;
    });
    return c;
  }, [rows]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows || []).filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (only === "stay" && !r.stay_dates.length) return false;
      if (only === "exact" && !r.match.exact) return false;
      if (only === "payer" && !payerToCheck(r)) return false;
      if (only === "missing" && r.match.found) return false;
      if (!needle) return true;
      return searchText(r).includes(needle);
    });
  }, [rows, filter, only, q]);

  const shownTotal = shown.reduce((sum, r) => sum + r.amount_inr, 0);

  const act = async (row: PaymentRow, action: "verify" | "reopen", onlyNights?: string[]) => {
    const question = onlyNights
      ? `Verify ${row.member.name}'s payment for ₹${row.amount_inr - STAY_NIGHT_INR * (row.stay_dates.length - onlyNights.length)}: ${[row.purpose === "entry" ? "entry" : "", onlyNights.length ? `night of ${stayNights(onlyNights)}` : "no accommodation"].filter(Boolean).join(", ")}?\n\nNot approved: night of ${stayNights(row.stay_dates.filter((d) => !onlyNights.includes(d)))}. They'll be emailed about this.`
      : action === "verify"
        ? `Verify ${row.member.name}'s payment ${row.transaction_id}?\n${paidFor(row)}: ₹${row.amount_inr}${row.match.exact ? "" : payerToCheck(row) ? "\n\n⚠ The payer's email in the college list is NOT this member's registered email. Someone else may have paid with this ID: ask for the receipt before you continue." : "\n\n⚠ This ID is NOT an exact match with the college list. Only continue if you checked it yourself."}\n\n${row.purpose === "entry" ? "Their entry pass will be issued and emailed." : "They'll be emailed that their accommodation is confirmed."}`
        : `Undo the decision for ${row.transaction_id} and move it back to pending?${row.purpose === "entry" ? " An issued pass will be cancelled." : ""}`;
    if (!window.confirm(question)) return;
    setBusyId(row.id);
    setError("");
    try {
      await api(`admin/payments/${row.id}/${action}`, { body: onlyNights ? { only_nights: onlyNights } : {} });
      setMsg(action === "verify" ? `Verified ${row.member.name} (${row.team.code}). ${row.purpose === "entry" ? "Pass issued." : "Accommodation confirmed."}` : `Moved ${row.transaction_id} back to pending.`);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId(null);
    }
  };

  const bulk = async () => {
    if (!window.confirm(`Verify all ${counts.exact} pending payments that exactly match the college list (ID + the right amount for what they chose + success status + the member's registered email)?`)) return;
    setBulkBusy(true);
    setError("");
    let total = 0;
    try {
      for (let i = 0; i < 40; i++) {
        const r = await api<{ verified: number; remaining: number }>("admin/payments/verify-exact", { body: { confirm: true } });
        total += r.verified;
        setMsg(`Verified ${total}…`);
        if (r.remaining === 0 || r.verified === 0) break;
      }
      setMsg(`Bulk verification done: ${total} payment(s) verified and emailed.`);
    } catch (e) {
      setError(`${errorText(e)} (${total} verified before the error)`);
    } finally {
      setBulkBusy(false);
      load();
    }
  };

  return (
    <>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}

      <div className="ops-filter" role="group" aria-label="Show payments">
        {([["pending", "To check"], ["verified", "Verified"], ["rejected", "Rejected"], ["all", "All"]] as const).map(([id, label]) => (
          <button key={id} className={filter === id ? "is-active" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {label} ({counts[id]})
          </button>
        ))}
      </div>
      <div className="ops-toolbar">
        <input className="ops-input" placeholder="Search name, team, phone or payment ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="ops-select" value={only} onChange={(e) => setOnly(e.target.value as Only)} aria-label="Narrow the list">
          <option value="all">Everyone</option>
          <option value="stay">With accommodation</option>
          <option value="exact">Matches college list</option>
          <option value="payer">Check who paid</option>
          <option value="missing">Not in college list</option>
        </select>
        {counts.exact > 0 && (
          <button className="ops-btn ops-btn--good" onClick={bulk} disabled={bulkBusy}>
            {bulkBusy ? "Verifying…" : `Verify all that match (${counts.exact})`}
          </button>
        )}
        <button className="ops-btn" onClick={load} aria-label="Refresh">↻</button>
      </div>

      {!rows ? (
        <div className="ops-spinner" />
      ) : (
        <>
          <p className="ops-muted" style={{ margin: "0 0 12px" }}>
            {shown.length} payment{shown.length === 1 ? "" : "s"} · ₹{shownTotal.toLocaleString("en-IN")}
          </p>
          <div className="ops-pays">
            {shown.map((r) => (
              <PaymentCard key={r.id} row={r}>
                {r.status === "pending" ? (
                  <>
                    <button className="ops-btn ops-btn--danger" disabled={busyId === r.id} onClick={() => setRejecting(r)}>
                      Reject
                    </button>
                    {r.match.nights_paid == null ? (
                      <button className="ops-btn ops-btn--good" disabled={busyId === r.id} onClick={() => act(r, "verify")}>
                        Verify
                      </button>
                    ) : (
                      /* Paid for fewer nights than chosen: approve only what the money covers. */
                      (r.match.nights_paid === 0 ? [[]] : r.stay_dates.map((d) => [d])).map((nights) => (
                        <button key={nights.join()} className="ops-btn ops-btn--good" disabled={busyId === r.id} onClick={() => act(r, "verify", nights)}>
                          {nights.length ? `Verify, ${stayNights(nights)} only` : "Verify, no stay"}
                        </button>
                      ))
                    )}
                  </>
                ) : can(null) ? (
                  <button className="ops-btn ops-btn--sm" disabled={busyId === r.id} onClick={() => act(r, "reopen")}>
                    Undo
                  </button>
                ) : (
                  <span className="ops-small">Only the admin can undo</span>
                )}
              </PaymentCard>
            ))}
          </div>
          {shown.length === 0 && <div className="ops-empty">{filter === "pending" && !q && only === "all" ? "Nothing to check. All done!" : "No payments here."}</div>}
        </>
      )}

      {rejecting && (
        <RejectModal
          row={rejecting}
          onClose={() => setRejecting(null)}
          onDone={async (name) => {
            setRejecting(null);
            setMsg(`Rejected ${name}'s submission. They've been emailed to resubmit.`);
            await load();
          }}
        />
      )}
    </>
  );
}

const REASONS = [
  "This transaction ID is not in the college payment records.",
  "The amount paid does not match what you chose (entry fee and accommodation nights).",
  "The payment status is failed or refunded.",
  "This payment was made for a different participant.",
];

function RejectModal({ row, onClose, onDone }: { row: PaymentRow; onClose: () => void; onDone: (name: string) => void }) {
  const [reason, setReason] = useState(row.match.found ? "" : REASONS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`admin/payments/${row.id}/reject`, { body: { reason } });
      onDone(row.member.name);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Reject ${row.transaction_id}`} onClose={onClose}>
      <form className="ops-form" onSubmit={submit}>
        <p className="ops-muted">
          {row.member.name} ({row.team.code}) will get an email with this reason and can submit a corrected ID.
        </p>
        <div className="ops-actions">
          {REASONS.map((r) => (
            <button type="button" key={r} className="ops-btn ops-btn--sm" onClick={() => setReason(r)}>
              {r.split(" ").slice(0, 4).join(" ")}…
            </button>
          ))}
        </div>
        <label className="ops-field">
          <span>Reason (sent to participant)</span>
          <textarea className="ops-textarea" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--primary" disabled={busy || reason.trim().length < 3}>{busy ? "Rejecting…" : "Reject & notify"}</button>
        </div>
      </form>
    </Modal>
  );
}
