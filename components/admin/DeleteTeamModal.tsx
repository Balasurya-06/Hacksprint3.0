"use client";

import { useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/api";
import { Modal, type AdminTeam } from "./shared";

export default function DeleteTeamModal({ team, isAdmin, onClose, onDeleted }: { team: AdminTeam; isAdmin: boolean; onClose: () => void; onDeleted: () => void }) {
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
