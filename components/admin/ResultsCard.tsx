"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";
import { formatIST } from "@/lib/useResults";
import { Notice } from "./shared";

type Cfg = { config: { results_published: boolean; results_live: boolean; results_reveal_at: string } };

/* ISO ↔ <input type="datetime-local">, always in India time whatever the device is set to. */
const IST_OFFSET = 5.5 * 3_600_000;
const toInput = (iso: string) => new Date(new Date(iso).getTime() + IST_OFFSET).toISOString().slice(0, 16);
const fromInput = (value: string) => `${value.slice(0, 16)}:00+05:30`;

/** Admin only: paste the team names, pick the time, and every team goes public together. */
export default function ResultsCard({ onTeamsAdded }: { onTeamsAdded: () => void }) {
  const [cfg, setCfg] = useState<Cfg["config"] | null>(null);
  const [at, setAt] = useState("");
  const [names, setNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<Cfg>("admin/config")
      .then((r) => {
        setCfg(r.config);
        setAt(toInput(r.config.results_reveal_at));
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      setMsg(await fn());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const patch = async (body: Record<string, unknown>) => {
    const { config } = await api<Cfg>("admin/config", { method: "PATCH", body });
    setCfg(config);
    setAt(toInput(config.results_reveal_at));
    return config;
  };

  const addNames = () =>
    run(async () => {
      const r = await api<{ added: number; already_there: number }>("admin/teams/names", { body: { names } });
      setNames("");
      onTeamsAdded();
      return `Added ${r.added} team(s) as shortlisted.${r.already_there ? ` ${r.already_there} were already on the list.` : ""}`;
    });

  const schedule = () => {
    const iso = fromInput(at);
    const past = new Date(iso).getTime() <= Date.now();
    if (!window.confirm(past ? "That time has already passed, so all teams will be published right away. Continue?" : `Publish all teams together on ${formatIST(iso)}?`)) return;
    run(async () => {
      const c = await patch({ results_published: true, results_at: iso });
      return c.results_live ? "Results are live for all teams." : `Scheduled. All teams will appear on ${formatIST(c.results_reveal_at)}.`;
    });
  };

  const publishNow = () => {
    if (!window.confirm("Publish all teams right now?")) return;
    run(async () => {
      await patch({ results_published: true, results_at: "now" });
      return "Results are live for all teams.";
    });
  };

  const hide = () => {
    if (!window.confirm("Hide the results from the public? Shortlisted members can still log in.")) return;
    run(async () => {
      await patch({ results_published: false });
      return "Results hidden.";
    });
  };

  if (!cfg) return error ? <Notice kind="error">{error}</Notice> : null;
  const { results_published: published, results_live: live } = cfg;

  return (
    <div className={`ops-card ops-form ${published ? "" : "ops-card--accent"}`} style={{ marginBottom: 18 }}>
      <div>
        <h2 className="ops-h2">Results are {live ? "live" : published ? "scheduled" : "not scheduled yet"}</h2>
        <p className="ops-small">
          {live
            ? "Every team is listed on the home page and on /results."
            : published
              ? `All teams appear together on ${formatIST(cfg.results_reveal_at)}. Nobody outside the console sees a name before that.`
              : "Add the teams, set the time, then schedule. All teams appear on the home page together at that time."}
        </p>
      </div>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}

      <div className="ops-grid ops-grid--2" style={{ alignItems: "start" }}>
        <div className="ops-form">
          <label className="ops-field">
            <span>1. Paste shortlisted team names, one per line</span>
            <textarea className="ops-textarea" rows={5} value={names} onChange={(e) => setNames(e.target.value)} placeholder={"Byte Busters\nCode Crusaders\nNull Pointers"} />
          </label>
          <button className="ops-btn" disabled={busy || !names.trim()} onClick={addNames}>Add teams</button>
          <p className="ops-small">Names are enough for the results. Members can log in only after you import their details under Teams &amp; members; the file fills in these same teams.</p>
        </div>
        <div className="ops-form">
          <label className="ops-field">
            <span>2. Publish all teams at (India time)</span>
            <input className="ops-input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
          </label>
          <div className="ops-actions">
            <button className="ops-btn ops-btn--primary" disabled={busy || !at} onClick={schedule}>{published ? "Change time" : "Schedule results"}</button>
            {!live && <button className="ops-btn" disabled={busy} onClick={publishNow}>Publish now</button>}
            {published && <button className="ops-btn ops-btn--danger" disabled={busy} onClick={hide}>{live ? "Hide results" : "Cancel schedule"}</button>}
            {live && <a className="ops-btn" href="/results" target="_blank" rel="noopener noreferrer">View /results ↗</a>}
          </div>
        </div>
      </div>
    </div>
  );
}
