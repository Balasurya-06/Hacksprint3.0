"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import StayPicker, { NO_CHOICE, stayBody, stayReady, type StayChoice } from "@/components/ops/StayPicker";
import { FINALE_FEE_INR } from "@/lib/fee";
import { api, errorText, formatDate } from "@/lib/api";
import { Modal, Notice, PayBadge, TeamBadge, type AdminMember, type AdminTeam, type Can, type TeamStatus } from "./shared";

type PayFilter = "all" | "incomplete" | "complete" | "pending";
type MemberForm = { name: string; email: string; phone: string; college: string };
const emptyMember: MemberForm = { name: "", email: "", phone: "", college: "" };

export default function TeamsTab({ can }: { can: Can }) {
  const canEdit = can("teams_edit");
  const [teams, setTeams] = useState<AdminTeam[] | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<TeamStatus | "all">("all");
  const [pay, setPay] = useState<PayFilter>("all");
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [modal, setModal] = useState<
    | null
    | { kind: "import" }
    | { kind: "addTeam" }
    | { kind: "editTeam"; team: AdminTeam }
    | { kind: "addMember"; team: AdminTeam }
    | { kind: "editMember"; team: AdminTeam; member: AdminMember }
    | { kind: "record"; member: AdminMember; purpose: "entry" | "stay" }
    | { kind: "delete"; team: AdminTeam }
  >(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ teams: AdminTeam[] }>("admin/teams")
        .then((r) => setTeams(r.teams))
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const replaceTeam = (t: AdminTeam) => setTeams((all) => (all ? all.map((x) => (x.id === t.id ? t : x)) : all));

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (teams || []).filter((t) => {
      if (status !== "all" && t.status !== status) return false;
      const done = t.members.length > 0 && t.paid === t.members.length;
      if (pay === "complete" && !done) return false;
      if (pay === "incomplete" && done) return false;
      if (pay === "pending" && !t.members.some((m) => m.payment_status === "pending")) return false;
      if (!needle) return true;
      const hay = [t.code, t.name, t.track, ...t.members.flatMap((m) => [m.name, m.email, m.phone, m.submission?.transaction_id || "", m.pass_code || ""])].join(" ").toLowerCase();
      return hay.includes(needle);
    });
  }, [teams, q, status, pay]);

  const toggle = (id: number) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /* fn returns false when the person pressed Cancel, so no success message is shown. */
  const run = async (fn: () => Promise<void | false>, ok?: string) => {
    setError("");
    try {
      if ((await fn()) !== false && ok) setMsg(ok);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const setTeamStatus = (t: AdminTeam, s: TeamStatus) =>
    run(async () => {
      if (!window.confirm(`Change ${t.code} ${t.name} to "${s}"?`)) return false;
      replaceTeam((await api<{ team: AdminTeam }>(`admin/teams/${t.id}`, { method: "PATCH", body: { status: s } })).team);
    }, `Status updated.`);

  const deleteMember = (m: AdminMember) =>
    run(async () => {
      if (!window.confirm(`Remove ${m.name} (${m.email})?`)) return false;
      replaceTeam((await api<{ team: AdminTeam }>(`admin/members/${m.id}`, { method: "DELETE" })).team);
    }, "Member removed.");

  const invite = (body: Record<string, unknown>, label: string) =>
    run(async () => {
      if (!window.confirm(`Send the shortlist email with login steps to ${label}?`)) return;
      const r = await api<{ queued: number }>("admin/invites", { body });
      setMsg(r.queued ? `Email queued for ${r.queued} member(s).` : "Nobody was emailed: only shortlisted teams get this email.");
      await load();
    });

  const totals = useMemo(() => {
    const all = teams || [];
    return { teams: all.length, members: all.reduce((n, t) => n + t.members.length, 0) };
  }, [teams]);

  return (
    <>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}

      <div className="ops-toolbar">
        <input className="ops-input" placeholder="Search team, member, email, phone, transaction, pass code…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="ops-select" value={status} onChange={(e) => setStatus(e.target.value as TeamStatus | "all")} aria-label="Team status">
          <option value="all">All statuses</option>
          <option value="shortlisted">Shortlisted</option>
          <option value="waitlist">Waitlist</option>
          <option value="withdrawn">Withdrawn</option>
        </select>
        <select className="ops-select" value={pay} onChange={(e) => setPay(e.target.value as PayFilter)} aria-label="Payment filter">
          <option value="all">Any payment state</option>
          <option value="incomplete">Someone hasn&apos;t paid</option>
          <option value="pending">Has pending verification</option>
          <option value="complete">Everyone paid</option>
        </select>
        {canEdit && (
          <>
            <a className="ops-btn" href="/api/admin/teams/template.xlsx">⬇ Excel template</a>
            <button className="ops-btn" onClick={() => setModal({ kind: "import" })}>Import Excel / CSV</button>
            <button className="ops-btn ops-btn--primary" onClick={() => setModal({ kind: "addTeam" })}>+ Team</button>
          </>
        )}
      </div>
      <p className="ops-small" style={{ marginBottom: 12 }}>
        {shown.length} of {totals.teams} teams · {totals.members} participants ·{" "}
        <button className="ops-link" onClick={() => setOpen(new Set(shown.map((t) => t.id)))}>expand all</button> ·{" "}
        <button className="ops-link" onClick={() => setOpen(new Set())}>collapse all</button>
      </p>

      {!teams && <div className="ops-spinner" />}
      {shown.map((t) => (
        <div className="ops-team" key={t.id}>
          <div className="ops-team-head" onClick={() => toggle(t.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && toggle(t.id)} aria-expanded={open.has(t.id)}>
            <div className="ops-team-title">
              <span className="ops-mono" style={{ color: "var(--red-soft)" }}>{t.code}</span>
              <b>{t.name}</b>
              <TeamBadge status={t.status} />
              {t.track && <span className="ops-small">{t.track}</span>}
            </div>
            <div className="ops-team-title">
              <span className="ops-dots" aria-label={`${t.paid} of ${t.members.length} paid`}>
                {t.members.map((m) => <i key={m.id} className={m.payment_status} title={`${m.name}: ${m.payment_status}`} />)}
              </span>
              <span className="ops-small">{t.paid}/{t.members.length} paid</span>
              {canEdit && (
                <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={(e) => { e.stopPropagation(); setModal({ kind: "delete", team: t }); }} onKeyDown={(e) => e.stopPropagation()} aria-label={`Delete team ${t.name}`}>
                  Delete
                </button>
              )}
              <span aria-hidden="true">{open.has(t.id) ? "▴" : "▾"}</span>
            </div>
          </div>

          {open.has(t.id) && (
            <div style={{ marginTop: 14 }}>
              <div className="ops-table-wrap">
                <table className="ops-table ops-table--cards">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Contact</th>
                      <th>Payment</th>
                      <th>Pass</th>
                      <th>Activity</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.members.map((m) => (
                      <tr key={m.id}>
                        <td data-label="Member">
                          <b>{m.name}</b> {m.is_leader && <span className="ops-badge ops-badge--lead">Lead</span>}
                          {m.college && <div className="ops-small">{m.college}</div>}
                        </td>
                        <td data-label="Contact" className="ops-small">
                          {m.email}
                          <br />
                          {m.phone || "—"}
                        </td>
                        <td data-label="Payment">
                          <PayBadge status={m.payment_status} />
                          {m.submission && <div className="ops-small ops-mono">{m.submission.transaction_id}</div>}
                          {m.submission?.reject_reason && m.payment_status === "rejected" && <div className="ops-small">“{m.submission.reject_reason}”</div>}
                        </td>
                        <td data-label="Pass" className="ops-small">
                          {m.pass_code ? <span className="ops-mono">{m.pass_code}</span> : "—"}
                          {m.checked_in_at && <div style={{ color: "#4ade80" }}>In: {formatDate(m.checked_in_at)}</div>}
                        </td>
                        <td data-label="Activity" className="ops-small">
                          Invited: {m.invited_at ? formatDate(m.invited_at) : "no"}
                          <br />
                          Email verified: {m.account_ready ? "yes" : "no"}
                          <br />
                          Login: {m.last_login_at ? formatDate(m.last_login_at) : "never"}
                        </td>
                        <td data-label="Actions">
                          <div className="ops-actions">
                            {canEdit && <button className="ops-btn ops-btn--sm" onClick={() => setModal({ kind: "editMember", team: t, member: m })}>Edit</button>}
                            {can("payments") && (m.payment_status === "unpaid" || m.payment_status === "rejected") && (
                              <button className="ops-btn ops-btn--sm" onClick={() => setModal({ kind: "record", member: m, purpose: "entry" })}>Record payment</button>
                            )}
                            {can("payments") && (m.payment_status === "pending" || m.payment_status === "verified") && (
                              <button className="ops-btn ops-btn--sm" onClick={() => setModal({ kind: "record", member: m, purpose: "stay" })}>Record stay</button>
                            )}
                            {can("emails") && <button className="ops-btn ops-btn--sm" onClick={() => invite({ scope: "member", member_id: m.id }, m.name)}>Email</button>}
                            {canEdit && m.payment_status !== "verified" && (
                              <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => deleteMember(m)} aria-label={`Remove ${m.name}`}>✕</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {t.notes && <p className="ops-small" style={{ marginTop: 10 }}>Notes: {t.notes}</p>}
              {(canEdit || can("emails")) && (
              <div className="ops-actions" style={{ marginTop: 12 }}>
                {canEdit && t.members.length < 5 && <button className="ops-btn ops-btn--sm" onClick={() => setModal({ kind: "addMember", team: t })}>+ Member</button>}
                {canEdit && <button className="ops-btn ops-btn--sm" onClick={() => setModal({ kind: "editTeam", team: t })}>Edit team</button>}
                {can("emails") && <button className="ops-btn ops-btn--sm" onClick={() => invite({ scope: "team", team_id: t.id }, `all members of ${t.name}`)}>Email team</button>}
                {canEdit && <><select className="ops-select" style={{ width: "auto", minHeight: 34 }} value={t.status} onChange={(e) => setTeamStatus(t, e.target.value as TeamStatus)} aria-label="Change team status">
                  <option value="shortlisted">Shortlisted</option>
                  <option value="waitlist">Waitlist</option>
                  <option value="withdrawn">Withdrawn</option>
                </select>
                <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => setModal({ kind: "delete", team: t })}>Delete team</button></>}
              </div>
              )}
            </div>
          )}
        </div>
      ))}
      {teams && shown.length === 0 && <div className="ops-empty">No teams match. Import your shortlist to get started.</div>}

      {modal?.kind === "import" && <ImportModal onClose={() => setModal(null)} onDone={(n) => { setModal(null); setMsg(n); load(); }} />}
      {modal?.kind === "addTeam" && <TeamModal onClose={() => setModal(null)} onSaved={() => { setModal(null); setMsg("Team created."); load(); }} />}
      {modal?.kind === "editTeam" && <TeamModal team={modal.team} onClose={() => setModal(null)} onSaved={(t) => { setModal(null); if (t) replaceTeam(t); setMsg("Team updated."); }} />}
      {modal?.kind === "addMember" && <MemberModal team={modal.team} onClose={() => setModal(null)} onSaved={(t) => { setModal(null); replaceTeam(t); setMsg("Member added."); }} />}
      {modal?.kind === "editMember" && <MemberModal team={modal.team} member={modal.member} onClose={() => setModal(null)} onSaved={(t) => { setModal(null); replaceTeam(t); setMsg("Member updated."); }} />}
      {modal?.kind === "delete" && (
        <DeleteTeamModal
          team={modal.team}
          isAdmin={can(null)}
          onClose={() => setModal(null)}
          onDeleted={() => {
            const { id, code, name } = modal.team;
            setModal(null);
            setTeams((all) => all?.filter((x) => x.id !== id) || null);
            setMsg(`${code} ${name} was deleted.`);
          }}
        />
      )}
      {modal?.kind === "record" && <RecordModal member={modal.member} purpose={modal.purpose} fee={FINALE_FEE_INR} onClose={() => setModal(null)} onSaved={(t) => { setModal(null); replaceTeam(t); setMsg("Payment recorded and verified. They've been emailed."); }} />}
    </>
  );
}

function DeleteTeamModal({ team, isAdmin, onClose, onDeleted }: { team: AdminTeam; isAdmin: boolean; onClose: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const paid = team.paid > 0;

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`admin/teams/${team.id}`, { method: "DELETE", body: { confirm } });
      onDeleted();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Delete this team?" onClose={onClose}>
      <form className="ops-form" onSubmit={remove}>
        <p style={{ margin: 0 }}>
          <b>{team.name}</b> <span className="ops-mono">({team.code})</span> and its {team.members.length} {team.members.length === 1 ? "member" : "members"} will be deleted, with their payments, entry passes and check-ins. They can&apos;t log in any more. <b>This can&apos;t be undone.</b>
        </p>
        {team.members.length > 0 && <p className="ops-small">{team.members.map((m) => m.name).join(", ")}</p>}
        <p className="ops-small">Team dropped out? Close this and set its status to &quot;Withdrawn&quot; instead, so the records are kept.</p>
        {paid && !isAdmin && <div className="ops-alert ops-alert--warn">This team has verified payments. Only an admin can delete it.</div>}
        {paid && isAdmin && (
          <>
            <div className="ops-alert ops-alert--warn">{team.paid} of {team.members.length} members have a verified payment. Their payment records will be lost.</div>
            <label className="ops-field">
              <span>Type {team.code} to confirm</span>
              <input className="ops-input ops-mono" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            </label>
          </>
        )}
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--danger" disabled={busy || (paid && (!isAdmin || confirm.trim().toUpperCase() !== team.code.toUpperCase()))}>{busy ? "Deleting…" : "Delete team"}</button>
        </div>
      </form>
    </Modal>
  );
}

function MemberFields({ value, onChange }: { value: MemberForm; onChange: (v: MemberForm) => void }) {
  const set = (k: keyof MemberForm) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="ops-row">
      <label className="ops-field"><span>Name</span><input className="ops-input" required minLength={2} maxLength={80} value={value.name} onChange={set("name")} /></label>
      <label className="ops-field"><span>Email</span><input className="ops-input" type="email" required maxLength={254} value={value.email} onChange={set("email")} /></label>
      <label className="ops-field"><span>Mobile</span><input className="ops-input" type="tel" maxLength={15} value={value.phone} onChange={set("phone")} /></label>
      <label className="ops-field"><span>College</span><input className="ops-input" maxLength={120} value={value.college} onChange={set("college")} /></label>
    </div>
  );
}

function TeamModal({ team, onClose, onSaved }: { team?: AdminTeam; onClose: () => void; onSaved: (t?: AdminTeam) => void }) {
  const [form, setForm] = useState({ code: team?.code || "", name: team?.name || "", status: team?.status || "shortlisted", track: team?.track || "", notes: team?.notes || "" });
  const [members, setMembers] = useState<MemberForm[]>([{ ...emptyMember }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (team) onSaved((await api<{ team: AdminTeam }>(`admin/teams/${team.id}`, { method: "PATCH", body: form })).team);
      else {
        await api("admin/teams", { body: { ...form, members } });
        onSaved();
      }
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={team ? `Edit ${team.code}` : "New team"} onClose={onClose} wide={!team}>
      <form className="ops-form" onSubmit={submit}>
        <div className="ops-row">
          <label className="ops-field"><span>Team ID</span><input className="ops-input" required pattern=".*\S.*" maxLength={16} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></label>
          <label className="ops-field"><span>Team name</span><input className="ops-input" required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="ops-field"><span>Track</span><input className="ops-input" maxLength={60} value={form.track} onChange={(e) => setForm({ ...form, track: e.target.value })} /></label>
          <label className="ops-field">
            <span>Status</span>
            <select className="ops-select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TeamStatus })}>
              <option value="shortlisted">Shortlisted</option>
              <option value="waitlist">Waitlist</option>
              <option value="withdrawn">Withdrawn</option>
            </select>
          </label>
        </div>
        <label className="ops-field"><span>Internal notes</span><textarea className="ops-textarea" maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
        {!team && (
          <>
            <p className="ops-small">Members (the first one is the team lead):</p>
            {members.map((m, i) => (
              <div key={i} style={{ paddingBottom: 10, borderBottom: "1px solid var(--line)" }}>
                <MemberFields value={m} onChange={(v) => setMembers(members.map((x, j) => (j === i ? v : x)))} />
              </div>
            ))}
            <div className="ops-actions">
              {members.length < 5 && <button type="button" className="ops-btn ops-btn--sm" onClick={() => setMembers([...members, { ...emptyMember }])}>+ Member</button>}
              {members.length > 1 && <button type="button" className="ops-btn ops-btn--sm" onClick={() => setMembers(members.slice(0, -1))}>− Remove last</button>}
            </div>
          </>
        )}
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}

function MemberModal({ team, member, onClose, onSaved }: { team: AdminTeam; member?: AdminMember; onClose: () => void; onSaved: (t: AdminTeam) => void }) {
  const [form, setForm] = useState<MemberForm>(member ? { name: member.name, email: member.email, phone: member.phone, college: member.college } : { ...emptyMember });
  const [makeLeader, setMakeLeader] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = member
        ? await api<{ team: AdminTeam }>(`admin/members/${member.id}`, { method: "PATCH", body: { ...form, make_leader: makeLeader } })
        : await api<{ team: AdminTeam }>(`admin/teams/${team.id}/members`, { body: form });
      onSaved(r.team);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={member ? `Edit ${member.name}` : `Add member to ${team.name}`} onClose={onClose} wide>
      <form className="ops-form" onSubmit={submit}>
        <MemberFields value={form} onChange={setForm} />
        {member && !member.is_leader && (
          <label className="ops-check"><input type="checkbox" checked={makeLeader} onChange={(e) => setMakeLeader(e.target.checked)} />Make this member the team lead</label>
        )}
        {member && member.payment_status !== "unpaid" && <div className="ops-alert ops-alert--warn">This member has already submitted a payment. Change details only to fix typos.</div>}
        {member && form.email !== member.email && <div className="ops-alert ops-alert--warn">Changing the email hands this seat to the owner of the new address: the current person is logged out, their medical note is erased and any old entry pass stops working. Press Email afterwards to send the login steps.</div>}
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Modal>
  );
}

function RecordModal({ member, purpose, fee, onClose, onSaved }: { member: AdminMember; purpose: "entry" | "stay"; fee: number; onClose: () => void; onSaved: (t: AdminTeam) => void }) {
  const [txn, setTxn] = useState("");
  const [note, setNote] = useState("");
  const [stay, setStay] = useState<StayChoice>(NO_CHOICE);
  const ready = stayReady(stay) && (purpose === "entry" || stay.days > 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm(`Record ${txn} for ${member.name} and verify it now? Only do this after checking it in the college payment list.`)) return;
    setBusy(true);
    setError("");
    try {
      onSaved((await api<{ team: AdminTeam }>(`admin/members/${member.id}/record-payment`, { body: { transaction_id: txn, note, purpose, ...stayBody(stay) } })).team);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Record ${purpose === "entry" ? "payment" : "accommodation"} for ${member.name}`} onClose={onClose}>
      <form className="ops-form" onSubmit={submit}>
        <p className="ops-muted">Use this when a participant paid but can&apos;t submit the ID themselves. It will be verified straight away and they&apos;ll be emailed.</p>
        <p className="ops-small">{purpose === "entry" ? "Did they also pay for accommodation?" : "Which night did they pay for?"}</p>
        <StayPicker arrivalOptional value={stay} onChange={setStay} fee={purpose === "entry" ? fee : 0} />
        <label className="ops-field"><span>Transaction / Payment ID</span><input className="ops-input ops-mono" required maxLength={60} value={txn} onChange={(e) => setTxn(e.target.value)} /></label>
        <label className="ops-field"><span>Note (internal)</span><input className="ops-input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Sent receipt on WhatsApp" /></label>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--good" disabled={busy || !ready || txn.trim().length < 6}>{busy ? "Saving…" : "Record & verify"}</button>
        </div>
      </form>
    </Modal>
  );
}

type ImportResult = { dry_run: boolean; committed: boolean; teams: number; members: number; errors: string[]; preview: { code: string; name: string; status: string; members: string[] }[] };

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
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
          <a className="ops-link" href="/api/admin/teams/template.xlsx">Download template (.xlsx)</a>
        </div>
        <p className="ops-small">
          Only teams with status <b>shortlisted</b> (or empty) can log in and pay. They can log in as soon as you add them, even before the results are published. Use <b>waitlist</b> for reserve teams. A file with one row per member (Team Name, Member Name, Email, Phone, Role = Lead, College) also works. Check the file first: nothing is saved if any row has a problem.
        </p>
        <input className="ops-input" type="file" accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] || null); setResult(null); }} />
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
