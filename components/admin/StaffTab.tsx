"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Modal, Notice } from "./shared";

type StaffRow = {
  id: number;
  username: string;
  display_name: string;
  role: "admin" | "coordinator";
  permissions: string[];
  active: boolean;
  last_login: string | null;
  created_by: string | null;
};

/* Ready-made permission sets for the usual coordinator jobs. */
const PRESETS: { label: string; perms: string[] }[] = [
  { label: "Payment verifier", perms: ["payments", "receipts"] },
  { label: "Gate volunteer", perms: ["checkin"] },
  { label: "Help desk", perms: ["teams_view", "overview"] },
  { label: "Food counter", perms: ["meals"] },
  { label: "Accommodation desk", perms: ["stay"] },
  { label: "Medical desk", perms: ["medical", "teams_view"] },
];

export default function StaffTab() {
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<StaffRow | "new" | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ staff: StaffRow[]; permissions: Record<string, string> }>("admin/staff")
        .then((r) => {
          setRows(r.staff);
          setLabels(r.permissions);
        })
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const remove = async (u: StaffRow) => {
    if (!window.confirm(`Delete coordinator "${u.username}"? They're logged out immediately. (Deactivate instead to keep the account.)`)) return;
    try {
      await api(`admin/staff/${u.id}`, { method: "DELETE" });
      setMsg(`Deleted ${u.username}.`);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggleActive = async (u: StaffRow) => {
    try {
      await api(`admin/staff/${u.id}`, { method: "PATCH", body: { active: !u.active } });
      setMsg(`${u.username} ${u.active ? "deactivated and logged out" : "reactivated"}.`);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}

      <div className="ops-card" style={{ marginBottom: 18 }}>
        <div className="ops-card-head" style={{ marginBottom: 6 }}>
          <div>
            <h2 className="ops-h2">Admin & coordinators</h2>
            <p className="ops-small">
              The admin has full access. Each coordinator gets only the permissions you tick. For example, a payment verifier can verify payments but can&apos;t edit teams, change settings or undo decisions.
            </p>
          </div>
          <button className="ops-btn ops-btn--primary" onClick={() => setEditing("new")}>+ Add coordinator</button>
        </div>
      </div>

      {!rows ? <div className="ops-spinner" /> : (
        <div className="ops-table-wrap">
          <table className="ops-table ops-table--cards">
            <thead><tr><th>Person</th><th>Role</th><th>Permissions</th><th>Last login</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td data-label="Person"><b>{u.display_name || u.username}</b><div className="ops-small">@{u.username}{u.created_by ? ` · added by ${u.created_by}` : ""}</div></td>
                  <td data-label="Role"><span className={`ops-badge ${u.role === "admin" ? "ops-badge--lead" : "ops-badge--unpaid"}`}>{u.role}</span></td>
                  <td data-label="Permissions">
                    {u.role === "admin" ? <span className="ops-small">Everything</span> : (
                      <div className="ops-perm-tags">{u.permissions.map((p) => <span key={p} title={labels[p]}>{labels[p] || p}</span>)}</div>
                    )}
                  </td>
                  <td data-label="Last login" className="ops-small">{u.last_login ? formatDate(u.last_login) : "never"}</td>
                  <td data-label="Status">{u.active ? <span className="ops-badge ops-badge--verified">active</span> : <span className="ops-badge ops-badge--withdrawn">disabled</span>}</td>
                  <td data-label="Actions">
                    {u.role === "admin" ? <span className="ops-small">Managed on the server</span> : (
                      <div className="ops-actions">
                        <button className="ops-btn ops-btn--sm" onClick={() => setEditing(u)}>Edit</button>
                        <button className="ops-btn ops-btn--sm" onClick={() => toggleActive(u)}>{u.active ? "Disable" : "Enable"}</button>
                        <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => remove(u)} aria-label={`Delete ${u.username}`}>✕</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <StaffModal
          row={editing === "new" ? null : editing}
          labels={labels}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            setMsg(text);
            load();
          }}
        />
      )}
    </>
  );
}

function StaffModal({ row, labels, onClose, onSaved }: { row: StaffRow | null; labels: Record<string, string>; onClose: () => void; onSaved: (msg: string) => void }) {
  const [username, setUsername] = useState(row?.username || "");
  const [displayName, setDisplayName] = useState(row?.display_name || "");
  const [password, setPassword] = useState("");
  const [perms, setPerms] = useState<string[]>(row?.permissions || ["payments", "receipts"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = (p: string) => setPerms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (row) {
        await api(`admin/staff/${row.id}`, { method: "PATCH", body: { display_name: displayName, permissions: perms, ...(password ? { password } : {}) } });
        onSaved(`Updated ${row.username}. They've been logged out so the new access applies on their next login.`);
      } else {
        await api("admin/staff", { body: { username, display_name: displayName, password, permissions: perms } });
        onSaved(`Created ${username}. Share the username and password with them privately (not in a group chat).`);
      }
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={row ? `Edit ${row.username}` : "Add a coordinator"} onClose={onClose} wide>
      <form className="ops-form" onSubmit={submit}>
        <div className="ops-row">
          <label className="ops-field">
            <span>Username</span>
            <input className="ops-input" required minLength={3} maxLength={40} pattern="[A-Za-z0-9._\-]+" value={username} onChange={(e) => setUsername(e.target.value)} disabled={!!row} autoComplete="off" />
          </label>
          <label className="ops-field">
            <span>Full name</span>
            <input className="ops-input" maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <label className="ops-field">
            <span>{row ? "New password (optional)" : "Password (min 12 characters)"}</span>
            <input className="ops-input" type="password" required={!row} minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
        </div>
        <div>
          <p className="ops-field" style={{ marginBottom: 8 }}><span>Quick presets</span></p>
          <div className="ops-actions">
            {PRESETS.map((p) => (
              <button type="button" key={p.label} className="ops-btn ops-btn--sm" onClick={() => setPerms(p.perms)}>{p.label}</button>
            ))}
          </div>
        </div>
        <div>
          <p className="ops-field" style={{ marginBottom: 8 }}><span>Permissions</span></p>
          <div className="ops-perm-grid">
            {Object.entries(labels).map(([key, label]) => (
              <label key={key} className="ops-check">
                <input type="checkbox" checked={perms.includes(key)} onChange={() => toggle(key)} />
                {label}
              </label>
            ))}
          </div>
          <p className="ops-small" style={{ marginTop: 8 }}>Settings, coordinator management and undoing payment decisions are always admin-only.</p>
        </div>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>Cancel</button>
          <button className="ops-btn ops-btn--primary" disabled={busy || perms.length === 0}>{busy ? "Saving…" : row ? "Save changes" : "Create coordinator"}</button>
        </div>
      </form>
    </Modal>
  );
}
