"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { STAY_NIGHT_INR, stayNights } from "@/lib/stay";
import { Modal, Notice, type Can, type PaymentRow } from "./shared";

type Filter = "pending" | "verified" | "rejected" | "all";

/* What the payment is for, e.g. "Entry + 4 Feb and 6 Feb (men)". */
const paidFor = (r: PaymentRow) =>
  [r.purpose === "entry" ? "Entry" : "", r.stay_dates.length ? `Stay ${stayNights(r.stay_dates)} (${r.stay_room})` : ""].filter(Boolean).join(" + ");

function MatchCell({ row }: { row: PaymentRow }) {
  const m = row.match;
  if (!m.found) {
    return (
      <div className="ops-match">
        <span className="bad">✕ Not in college list</span>
        {row.case_mismatch_with && <span className="warn">⚠ List has {row.case_mismatch_with} (different capital letters)</span>}
      </div>
    );
  }
  return (
    <div className="ops-match">
      <span className={m.exact ? "ok" : "warn"}>{m.exact ? "✓ Exact match" : "⚠ Found, check details"}</span>
      <span className={m.amount_ok ? "ok" : "bad"}>Amount: {m.amount ?? "?"} {m.amount_ok ? "" : `(expected ₹${row.amount_inr})`}</span>
      {m.nights_paid != null && <span className="bad">Chose {row.stay_dates.length} night{row.stay_dates.length > 1 ? "s" : ""}, paid for {m.nights_paid || "none"}</span>}
      <span className={m.status_ok ? "ok" : "bad"}>Status: {m.status || "listed"}</span>
      <span className={m.email_match || m.phone_match ? "ok" : "warn"}>
        Payer: {m.payer_name || m.email || m.phone || "—"} {m.email_match ? "· email ✓" : ""} {m.phone_match ? "· phone ✓" : ""}
      </span>
    </div>
  );
}

const searchText = (r: PaymentRow) =>
  `${r.transaction_id} ${r.payer_note} ${Object.values(r.payer).join(" ")} ${r.member.name} ${r.member.email} ${r.member.phone} ${r.team.code} ${r.team.name}`.toLowerCase();

export default function PaymentsTab({ can }: { can: Can }) {
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>("pending");
  const [matchOnly, setMatchOnly] = useState<"all" | "exact" | "missing">("all");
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
      if (matchOnly === "exact" && !r.match.exact) return false;
      if (matchOnly === "missing" && r.match.found) return false;
      if (!needle) return true;
      return searchText(r).includes(needle);
    });
  }, [rows, filter, matchOnly, q]);

  // Always listed under the queue, latest verification first. Follows the search box, not the two filters.
  const verified = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const at = (r: PaymentRow) => new Date(r.reviewed_at || r.created_at).getTime();
    return (rows || [])
      .filter((r) => r.status === "verified" && (!needle || searchText(r).includes(needle)))
      .sort((a, b) => at(b) - at(a));
  }, [rows, q]);
  const verifiedTotal = verified.reduce((sum, r) => sum + r.amount_inr, 0);

  const act = async (row: PaymentRow, action: "verify" | "reopen", onlyNights?: string[]) => {
    const question = onlyNights
      ? `Verify ${row.member.name}'s payment for ₹${row.amount_inr - STAY_NIGHT_INR * (row.stay_dates.length - onlyNights.length)}: ${[row.purpose === "entry" ? "entry" : "", onlyNights.length ? `night of ${stayNights(onlyNights)}` : "no accommodation"].filter(Boolean).join(", ")}?\n\nNot approved: night of ${stayNights(row.stay_dates.filter((d) => !onlyNights.includes(d)))}. They'll be emailed about this.`
      : action === "verify"
        ? `Verify ${row.member.name}'s payment ${row.transaction_id}?\n${paidFor(row)}: ₹${row.amount_inr}${row.match.exact ? "" : "\n\n⚠ This ID is NOT an exact match with the college list. Only continue if you checked it yourself."}\n\n${row.purpose === "entry" ? "Their entry pass will be issued and emailed." : "They'll be emailed that their accommodation is confirmed."}`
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
    if (!window.confirm(`Verify all ${counts.exact} pending payments that exactly match the college list (ID + the right amount for what they chose + success status)?`)) return;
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

      <div className="ops-toolbar">
        <select className="ops-select" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} aria-label="Status filter">
          <option value="pending">Pending ({counts.pending})</option>
          <option value="verified">Verified ({counts.verified})</option>
          <option value="rejected">Rejected ({counts.rejected})</option>
          <option value="all">All ({counts.all})</option>
        </select>
        <select className="ops-select" value={matchOnly} onChange={(e) => setMatchOnly(e.target.value as typeof matchOnly)} aria-label="Match filter">
          <option value="all">Any match</option>
          <option value="exact">Exact matches only</option>
          <option value="missing">Not in college list</option>
        </select>
        <input className="ops-input" placeholder="Search name, email, phone, team, transaction ID…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <button className="ops-btn ops-btn--good" onClick={bulk} disabled={bulkBusy || counts.exact === 0}>
          {bulkBusy ? "Verifying…" : `Verify all exact matches (${counts.exact})`}
        </button>
        <button className="ops-btn" onClick={load}>↻</button>
      </div>

      {!rows ? (
        <div className="ops-spinner" />
      ) : (
        <div className="ops-table-wrap">
          <table className="ops-table ops-table--cards">
            <thead>
              <tr>
                <th>Participant</th>
                <th>Team</th>
                <th>Transaction ID</th>
                <th>Submitted</th>
                <th>College list check</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td data-label="Participant">
                    <b>{r.member.name}</b> {r.member.is_leader && <span className="ops-badge ops-badge--lead">Lead</span>}
                    <div className="ops-small">{r.member.email}</div>
                    <div className="ops-small">{r.member.phone}</div>
                  </td>
                  <td data-label="Team">
                    <span className="ops-mono">{r.team.code}</span>
                    <div className="ops-small">{r.team.name}</div>
                  </td>
                  <td data-label="Transaction ID">
                    <span className="ops-mono" style={{ userSelect: "all" }}>{r.transaction_id}</span>
                    <div className="ops-small"><b>₹{r.amount_inr}</b> · {paidFor(r)}</div>
                    {r.payer.payer_name && (
                      <details className="ops-small">
                        <summary className="ops-link" style={{ cursor: "pointer" }}>Payer: {r.payer.payer_name}</summary>
                        {[r.payer.college, r.payer.department, r.payer.team_name, r.payer.email, r.payer.phone, r.payer.phone2].filter(Boolean).map((v, i) => <div key={i}>{v}</div>)}
                      </details>
                    )}
                    {r.payer_note && <div className="ops-small">{r.payer_note}</div>}
                    {r.paid_on && <div className="ops-small">Paid on {formatDate(r.paid_on, false)}</div>}
                    {r.recorded_by_admin && <div className="ops-small">Recorded by organiser</div>}
                  </td>
                  <td data-label="Submitted" className="ops-small">{formatDate(r.created_at)}</td>
                  <td data-label="College list check"><MatchCell row={r} /></td>
                  <td data-label="Status">
                    <span className={`ops-badge ops-badge--${r.status}`}>{r.status}</span>
                    {r.reviewed_by && <div className="ops-small">by {r.reviewed_by}</div>}
                    {r.reject_reason && <div className="ops-small">“{r.reject_reason}”</div>}
                  </td>
                  <td data-label="Actions">
                    <div className="ops-actions">
                      {r.status === "pending" ? (
                        <>
                          {r.match.nights_paid == null ? (
                            <button className="ops-btn ops-btn--sm ops-btn--good" disabled={busyId === r.id} onClick={() => act(r, "verify")}>
                              Verify
                            </button>
                          ) : (
                            /* Paid for fewer nights than chosen: approve only what the money covers. */
                            (r.match.nights_paid === 0 ? [[]] : r.stay_dates.map((d) => [d])).map((only) => (
                              <button key={only.join()} className="ops-btn ops-btn--sm ops-btn--good" disabled={busyId === r.id} onClick={() => act(r, "verify", only)}>
                                {only.length ? `Verify, ${stayNights(only)} only` : "Verify, no stay"}
                              </button>
                            ))
                          )}
                          <button className="ops-btn ops-btn--sm ops-btn--danger" disabled={busyId === r.id} onClick={() => setRejecting(r)}>
                            Reject
                          </button>
                        </>
                      ) : can(null) ? (
                        <button className="ops-btn ops-btn--sm" disabled={busyId === r.id} onClick={() => act(r, "reopen")}>
                          Undo
                        </button>
                      ) : (
                        <span className="ops-small">Only the admin can undo</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <div className="ops-empty">Nothing here.</div>}
        </div>
      )}

      {rows && filter !== "verified" && filter !== "all" && (
        <section style={{ marginTop: 32 }} aria-labelledby="verified-payments">
          <h2 className="ops-h2" id="verified-payments">Verified payments ({verified.length})</h2>
          <p className="ops-small" style={{ margin: "4px 0 12px" }}>
            Total ₹{verifiedTotal.toLocaleString("en-IN")}{q.trim() ? " for this search" : ""} · latest first
          </p>
          <div className="ops-table-wrap">
            <table className="ops-table ops-table--cards">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Participant</th>
                  <th>Team</th>
                  <th>Transaction ID</th>
                  <th>Amount</th>
                  <th>Verified</th>
                  {can(null) && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {verified.map((r, i) => (
                  <tr key={r.id}>
                    <td data-label="#" className="ops-small">{i + 1}</td>
                    <td data-label="Participant">
                      <b>{r.member.name}</b> {r.member.is_leader && <span className="ops-badge ops-badge--lead">Lead</span>}
                      <div className="ops-small">{r.member.email}</div>
                      <div className="ops-small">{r.member.phone}</div>
                    </td>
                    <td data-label="Team">
                      <span className="ops-mono">{r.team.code}</span>
                      <div className="ops-small">{r.team.name}</div>
                    </td>
                    <td data-label="Transaction ID">
                      <span className="ops-mono" style={{ userSelect: "all" }}>{r.transaction_id}</span>
                      {r.recorded_by_admin && <div className="ops-small">Recorded by organiser</div>}
                    </td>
                    <td data-label="Amount">₹{r.amount_inr}<div className="ops-small">{paidFor(r)}</div></td>
                    <td data-label="Verified" className="ops-small">
                      {r.reviewed_at ? formatDate(r.reviewed_at) : "—"}
                      {r.reviewed_by && <div>by {r.reviewed_by}</div>}
                    </td>
                    {can(null) && (
                      <td data-label="Actions">
                        <button className="ops-btn ops-btn--sm" disabled={busyId === r.id} onClick={() => act(r, "reopen")}>
                          Undo
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {verified.length === 0 && <div className="ops-empty">{q.trim() ? "No verified payments match your search." : "No verified payments yet."}</div>}
          </div>
        </section>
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
