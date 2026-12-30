"use client";

import { FormEvent, ReactNode, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Modal } from "@/components/admin/shared";
import type { Dashboard, MemberRow } from "./ParticipantPortal";
import PayStatusBadge from "./PayStatusBadge";

export type MemberFieldName = "name" | "email" | "phone" | "college";
export type MemberChange = {
  id: number;
  member_id: number | null;
  kind: "edit" | "remove";
  before: Record<MemberFieldName, string>;
  after: Partial<Record<MemberFieldName, string>>;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  review_note: string;
  created_at: string;
  reviewed_at: string | null;
};

const FIELD_LABEL: Record<MemberFieldName, string> = { name: "Name", email: "Email", phone: "Mobile", college: "College" };
const CHANGE_LABEL: Record<MemberChange["status"], string> = { pending: "Waiting for review", approved: "Approved", rejected: "Not approved", cancelled: "Cancelled" };
const CHANGE_BADGE: Record<MemberChange["status"], string> = { pending: "pending", approved: "verified", rejected: "rejected", cancelled: "unpaid" };

type Open = null | { mode: "add" } | { mode: "edit" | "remove"; member: MemberRow };

export default function TeamPanel({ dash, setDash }: { dash: Dashboard; setDash: (d: Dashboard) => void }) {
  const { me, team, config } = dash;
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const canChange = me.is_leader && config.team_edits_open;
  const pendingFor = (id: number) => team.changes.find((c) => c.member_id === id && c.status === "pending");

  const saved = (d: Dashboard, text: string) => {
    setDash(d);
    setOpen(null);
    setError("");
    setMsg(text);
  };

  const cancel = async (c: MemberChange) => {
    if (!window.confirm(`Cancel your request to ${c.kind} ${c.before.name}?`)) return;
    try {
      saved(await api<Dashboard>(`me/team/changes/${c.id}`, { method: "DELETE" }), "Request cancelled.");
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <div className="ops-card">
        <div className="ops-card-head">
          <div>
            <h2 className="ops-h2">Your team</h2>
            <p className="ops-small">
              {team.paid} of {team.size} members paid. Everyone pays their own entry fee and gets their own pass.
            </p>
          </div>
          {canChange && team.size < team.max_size && (
            <button className="ops-btn ops-btn--sm" onClick={() => setOpen({ mode: "add" })}>
              + Add member
            </button>
          )}
        </div>
        <div className="ops-progress" style={{ marginBottom: 16 }}>
          <i style={{ width: `${team.size ? (team.paid / team.size) * 100 : 0}%` }} />
        </div>
        {msg && <div className="ops-alert ops-alert--ok" role="status" style={{ marginBottom: 12 }}>{msg}</div>}
        {error && <div className="ops-alert ops-alert--error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
        <div className="ops-members">
          {team.members.map((m) => {
            const waiting = pendingFor(m.id);
            return (
              <div key={m.id} className={`ops-member ${m.id === me.id ? "is-me" : ""}`}>
                <div>
                  <div className="ops-member-name">
                    {m.name} {m.id === me.id && <span className="ops-small">(you)</span>}
                  </div>
                  {m.email && <div className="ops-small" style={{ overflowWrap: "anywhere" }}>{m.email}{m.phone ? ` · ${m.phone}` : ""}</div>}
                  {!m.account_ready && <div className="ops-small">Hasn&apos;t verified their email yet</div>}
                </div>
                <div className="ops-actions">
                  {m.is_leader && <span className="ops-badge ops-badge--lead">Lead</span>}
                  <PayStatusBadge status={m.payment_status} />
                  {waiting && <span className="ops-badge ops-badge--pending">{waiting.kind === "remove" ? "Removal" : "Edit"} in review</span>}
                  {canChange && !waiting && (
                    <>
                      <button className="ops-btn ops-btn--sm" onClick={() => setOpen({ mode: "edit", member: m })} aria-label={`Edit ${m.name}`}>
                        Edit
                      </button>
                      {!m.is_leader && m.can_be_changed && (
                        <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => setOpen({ mode: "remove", member: m })} aria-label={`Remove ${m.name}`}>
                          Remove
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="ops-small" style={{ marginTop: 14 }}>
          {canChange
            ? "New members get an email to verify their address and set up their own login. Edits and removals are sent to the organisers, and nothing changes until they approve. Someone who has paid can't be removed."
            : me.is_leader
              ? "Team changes are closed. Contact the organisers if you need one."
              : "Need to fix a name or replace a member? Ask your team lead. The organisers review every change."}
        </p>
      </div>

      {team.changes.length > 0 && (
        <div className="ops-card">
          <h2 className="ops-h2" style={{ marginBottom: 12 }}>Your requests</h2>
          <div className="ops-members">
            {team.changes.map((c) => (
              <div key={c.id} className="ops-member">
                <div>
                  <div className="ops-member-name">{c.kind === "remove" ? `Remove ${c.before.name}` : `Edit ${c.before.name}`}</div>
                  {c.kind === "edit" && <ChangeList before={c.before} after={c.after} />}
                  <div className="ops-small">
                    {formatDate(c.created_at)}
                    {c.review_note && <> · Organisers: {c.review_note}</>}
                  </div>
                </div>
                <div className="ops-actions">
                  <span className={`ops-badge ops-badge--${CHANGE_BADGE[c.status]}`}>{CHANGE_LABEL[c.status]}</span>
                  {c.status === "pending" && (
                    <button className="ops-btn ops-btn--sm" onClick={() => cancel(c)}>Cancel request</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {open?.mode === "remove" && <RemoveModal member={open.member} onClose={() => setOpen(null)} onSaved={saved} />}
      {(open?.mode === "add" || open?.mode === "edit") && (
        <MemberModal member={open.mode === "edit" ? open.member : null} onClose={() => setOpen(null)} onSaved={saved} />
      )}
    </>
  );
}

export function ChangeList({ before, after }: Pick<MemberChange, "before" | "after">) {
  return (
    <ul className="ops-small" style={{ margin: "4px 0", paddingLeft: 0, listStyle: "none", overflowWrap: "anywhere" }}>
      {(Object.keys(FIELD_LABEL) as MemberFieldName[])
        .filter((k) => after[k] !== undefined)
        .map((k) => (
          <li key={k}>
            {FIELD_LABEL[k]}: <s>{before[k] || "empty"}</s> → <b>{after[k] || "empty"}</b>
          </li>
        ))}
    </ul>
  );
}

function ReasonField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="ops-field">
      <span>Reason (the organisers read this)</span>
      <input className="ops-input" required minLength={3} maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. Can't travel on these dates" />
    </label>
  );
}

function Buttons({ children }: { children: ReactNode }) {
  return <div className="ops-actions" style={{ justifyContent: "flex-end" }}>{children}</div>;
}

type Saved = (d: Dashboard, text: string) => void;

function RemoveModal({ member, onClose, onSaved }: { member: MemberRow; onClose: () => void; onSaved: Saved }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSaved(await api<Dashboard>(`me/team/members/${member.id}`, { method: "DELETE", body: { reason } }), `Sent. ${member.name} stays in the team until the organisers approve.`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Remove ${member.name}?`} onClose={onClose}>
      <form className="ops-form" onSubmit={send}>
        <p style={{ margin: 0 }}>
          This asks the organisers to remove <b>{member.name}</b> from your team. Once they approve, this person can&apos;t log in any more. We&apos;ll email them and you.
        </p>
        <ReasonField value={reason} onChange={setReason} />
        {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
        <Buttons>
          <button type="button" className="ops-btn" onClick={onClose}>Keep in team</button>
          <button className="ops-btn ops-btn--danger" disabled={busy}>{busy ? "Sending…" : "Yes, ask to remove"}</button>
        </Buttons>
      </form>
    </Modal>
  );
}

/* member = null: add. Otherwise edit: fill in → check what will change → send for review. */
function MemberModal({ member, onClose, onSaved }: { member: MemberRow | null; onClose: () => void; onSaved: Saved }) {
  const before: MemberChange["before"] = { name: member?.name || "", email: member?.email || "", phone: member?.phone || "", college: member?.college || "" };
  const [form, setForm] = useState(before);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keys = Object.keys(FIELD_LABEL) as MemberFieldName[];
  const after = Object.fromEntries(keys.filter((k) => form[k].trim() !== before[k]).map((k) => [k, form[k].trim()])) as MemberChange["after"];
  const newEmail = after.email !== undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!confirming) {
      if (member && Object.keys(after).length === 0) return setError("Nothing was changed.");
      return setConfirming(true);
    }
    setBusy(true);
    try {
      if (member) onSaved(await api<Dashboard>(`me/team/members/${member.id}`, { method: "PATCH", body: { ...form, reason } }), "Sent. Nothing changes until the organisers approve.");
      else onSaved(await api<Dashboard>("me/team/members", { body: form }), `${form.name.trim()} was added. We've emailed ${form.email.trim()} how to verify and log in.`);
    } catch (err) {
      setError(errorText(err));
      setConfirming(false);
      setBusy(false);
    }
  };

  const field = (k: MemberFieldName, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="ops-field">
      <span>{label}</span>
      <input className="ops-input" required value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} />
    </label>
  );

  return (
    <Modal title={confirming ? "Is this correct?" : member ? `Edit ${member.name}` : "Add a member"} onClose={onClose}>
      <form className="ops-form" onSubmit={submit}>
        {confirming ? (
          <>
            {member ? (
              <ChangeList before={before} after={after} />
            ) : (
              <dl className="ops-kv">
                {keys.map((k) => (
                  <div key={k} style={{ display: "contents" }}>
                    <dt>{FIELD_LABEL[k]}</dt>
                    <dd style={{ overflowWrap: "anywhere" }}>{form[k].trim() || "—"}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="ops-alert ops-alert--warn">
              {member
                ? newEmail
                  ? `The organisers review this first. Once approved, ${before.email} can't log in any more, and the new address must be verified. Payments already made stay with this seat.`
                  : "The organisers review this first. Nothing changes until they approve."
                : "Check the email address carefully: the login code is sent there. Fixing it later needs the organisers' approval."}
            </div>
          </>
        ) : (
          <>
            {member && !member.is_leader && <p className="ops-small">To replace this member with someone else, enter the new person&apos;s name, email and mobile.</p>}
            {field("name", "Full name", { minLength: 2, maxLength: 80 })}
            {field("email", "Email (they log in with this)", { type: "email", maxLength: 254, disabled: member?.is_leader })}
            <div className="ops-row">
              {field("phone", "Mobile", { type: "tel", inputMode: "tel", minLength: 10, maxLength: 15 })}
              {field("college", "College", { maxLength: 120, required: false })}
            </div>
            {member && <ReasonField value={reason} onChange={setReason} />}
          </>
        )}
        {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
        <Buttons>
          <button type="button" className="ops-btn" onClick={() => (confirming ? setConfirming(false) : onClose())}>{confirming ? "Go back" : "Cancel"}</button>
          <button className="ops-btn ops-btn--primary" disabled={busy}>
            {busy ? "Sending…" : !confirming ? "Continue" : member ? "Send for review" : "Add member"}
          </button>
        </Buttons>
      </form>
    </Modal>
  );
}
