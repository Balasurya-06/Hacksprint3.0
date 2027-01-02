"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";
import ResultsCard from "./ResultsCard";
import { Notice } from "./shared";

type Team = { id: number; code: string; college: string; announcement_order: number | null; name: string; status: "shortlisted" | "waitlist" | "withdrawn" };

export default function ShortlistTab() {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const result = await api<{ teams: Team[]; uses_shortlist_sheet: boolean }>("admin/teams");
      setTeams(result.uses_shortlist_sheet
        ? result.teams.filter((t) => t.announcement_order !== null).sort((a, b) => (a.announcement_order ?? 0) - (b.announcement_order ?? 0))
        : result.teams);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => { Promise.resolve().then(load); }, [load]);

  return (
    <>
      <ResultsCard onTeamsAdded={load} />
      <div className="ops-card ops-form">
        <div className="ops-actions" style={{ justifyContent: "space-between" }}>
          <h2 className="ops-h2">Edit shortlisted team names</h2>
          <a href="/results" className="ops-btn ops-btn--sm" target="_blank" rel="noopener noreferrer">View shortlist ↗</a>
        </div>
        <p className="ops-small">Only shortlisted teams appear on the public list once results are published. Removing a team from the shortlist keeps its member records.</p>
        {error && <Notice kind="error">{error}<button className="ops-btn ops-btn--sm" onClick={load}>Retry</button></Notice>}
        {!teams && !error && <div className="ops-spinner" aria-label="Loading teams" />}
        {teams?.length === 0 && <div className="ops-empty">Upload the template above to get started.</div>}
        {teams?.map((team) => <TeamNameRow key={team.id} team={team} onSaved={(updated) => setTeams((rows) => rows?.map((row) => row.id === updated.id ? updated : row) ?? null)} />)}
      </div>
    </>
  );
}

function TeamNameRow({ team, onSaved }: { team: Team; onSaved: (team: Team) => void }) {
  const [name, setName] = useState(team.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const save = async (status = team.status) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<{ team: Team }>(`admin/teams/${team.id}`, { method: "PATCH", body: { name: name.trim(), status } });
      onSaved(result.team);
      setName(result.team.name);
      setMessage("Saved.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); save(); };
  return (
    <form className="ops-form" onSubmit={submit} style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
      <label className="ops-field">
        <span>{team.code} {team.college} · {team.status}</span>
        <input className="ops-input" required minLength={2} maxLength={80} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="ops-actions">
        <button className="ops-btn" disabled={busy || name.trim().length < 2}>{busy ? "Saving…" : "Save name"}</button>
        <button type="button" className="ops-btn" disabled={busy || name.trim().length < 2} onClick={() => save(team.status === "shortlisted" ? "withdrawn" : "shortlisted")}>
          {team.status === "shortlisted" ? "Remove from shortlist" : "Add to shortlist"}
        </button>
        {message && <span role="status" className="ops-small">{message}</span>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  );
}
