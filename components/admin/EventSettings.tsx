"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";

/* Meals list, backup download and speed check: the admin's event-day tools. */
export default function EventSettings() {
  const [meals, setMeals] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [speed, setSpeed] = useState("");

  useEffect(() => {
    api<{ meals: string[] }>("admin/event")
      .then((r) => setMeals(r.meals.join("\n")))
      .catch((e) => setError(errorText(e)));
  }, []);

  const save = async () => {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const list = (meals || "").split("\n").map((m) => m.trim()).filter(Boolean);
      const r = await api<{ meals: string[] }>("admin/event", { method: "PATCH", body: { meals: list } });
      setMeals(r.meals.join("\n"));
      setMsg("Meals saved.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const check = async () => {
    setSpeed("Checking…");
    try {
      const r = await api<{ database_ms: number }>("admin/speed");
      setSpeed(
        r.database_ms < 25
          ? `Good: the database answers in ${r.database_ms} ms.`
          : `The database answers in ${r.database_ms} ms, so it is far from the server that runs the dashboards. Running both in the same region would make them faster.`,
      );
    } catch (e) {
      setSpeed(errorText(e));
    }
  };

  return (
    <div className="ops-grid ops-grid--2" style={{ alignItems: "start", marginTop: 18 }}>
      <div className="ops-card ops-form">
        <h2 className="ops-h2">Meals</h2>
        {meals !== null && (
          <label className="ops-field">
            <span>One meal per line, in serving order</span>
            <textarea className="ops-textarea" rows={7} value={meals} onChange={(e) => setMeals(e.target.value)} />
          </label>
        )}
        <p className="ops-small">Each pass works once per meal. Unlimited tea &amp; coffee is always on the food counter, so don&apos;t add it here.</p>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        {msg && <div className="ops-alert ops-alert--ok">{msg}</div>}
        <button type="button" className="ops-btn" onClick={save} disabled={busy || meals === null}>{busy ? "Saving…" : "Save meals"}</button>
      </div>
      <div className="ops-card ops-form">
        <h2 className="ops-h2">Backup &amp; speed</h2>
        <p className="ops-small">Download a full copy before results day and again before the event. It contains phone numbers and medical notes, so keep it private.</p>
        <a className="ops-btn" href="/api/admin/backup.json" download>Download full backup</a>
        <button type="button" className="ops-btn" onClick={check}>Check database speed</button>
        {speed && <p className="ops-small" role="status">{speed}</p>}
      </div>
    </div>
  );
}
