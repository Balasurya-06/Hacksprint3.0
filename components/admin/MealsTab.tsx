"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText } from "@/lib/api";
import QrScanner from "./QrScanner";
import { Notice } from "./shared";

type Meals = { meals: { name: string; served: number | null; unlimited: boolean }[]; checked_in: number };
type Verdict = { result: "served" | "already" | "blocked" | "invalid"; message: string; code?: string; name?: string; team_code?: string; team_name?: string; served?: number };

const LOOK: Record<Verdict["result"], { title: string; css: string }> = {
  served: { title: "Serve ✓", css: "checked_in" },
  already: { title: "Already served", css: "already" },
  blocked: { title: "Not allowed", css: "blocked" },
  invalid: { title: "Invalid pass", css: "invalid" },
};

/* Food counter: pick the meal once, then just keep scanning. The camera restarts by itself. */
export default function MealsTab() {
  const [data, setData] = useState<Meals | null>(null);
  const [meal, setMeal] = useState("");
  const [code, setCode] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const paused = useRef(false);
  const last = useRef({ code: "", at: 0 });

  useEffect(() => {
    api<Meals>("admin/meals").then(setData).catch((e) => setError(errorText(e)));
  }, []);

  const clear = () => {
    setVerdict(null);
    setError("");
    last.current = { code: "", at: 0 };
  };

  const scan = useCallback(
    async (raw: string) => {
      const value = raw.trim();
      if (!value) return;
      // The same phone stays in front of the camera for a moment: don't count it as a second try.
      if (value === last.current.code && Date.now() - last.current.at < 4000) {
        last.current.at = Date.now();
        return;
      }
      paused.current = true;
      setBusy(true);
      setError("");
      try {
        const v = await api<Verdict>("admin/meals/scan", { body: { code: value, meal } });
        last.current = { code: value, at: Date.now() };
        setVerdict(v);
        if (v.served !== undefined) setData((d) => d && { ...d, meals: d.meals.map((m) => (m.name === meal ? { ...m, served: v.served! } : m)) });
        navigator.vibrate?.(v.result === "served" ? 80 : [200, 100, 200]);
      } catch (e) {
        setVerdict(null);
        // Not repeated automatically: the first try may have been recorded.
        const noAnswer = e instanceof ApiError && (e.status === 0 || e.status >= 500);
        setError(noAnswer ? "No answer from the server. Scan the pass again. If it then says “Already served” at this minute, the first scan was counted: serve the plate." : errorText(e));
      } finally {
        setBusy(false);
        window.setTimeout(() => {
          paused.current = false;
        }, 1200);
      }
    },
    [meal],
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    last.current = { code: "", at: 0 };
    scan(code);
    setCode("");
  };

  if (!data) return error ? <Notice kind="error">{error}</Notice> : <div className="ops-spinner" />;

  const unlimited = !!data.meals.find((m) => m.name === meal)?.unlimited;

  return (
    <>
      <div className="ops-meals" role="group" aria-label="Which meal is being served?">
        {data.meals.map((m) => (
          <button
            key={m.name}
            type="button"
            aria-pressed={meal === m.name}
            className={`ops-meal ${meal === m.name ? "is-on" : ""}`}
            onClick={() => {
              setMeal(m.name);
              clear();
            }}
          >
            <span>{m.name}</span>
            <b>{m.unlimited ? "∞" : m.served}</b>
            <small>{m.unlimited ? "unlimited, all 36 hours" : `of ${data.checked_in} checked in`}</small>
          </button>
        ))}
      </div>
      {data.meals.every((m) => m.unlimited) && <div className="ops-empty">No meals yet. The admin adds them in Settings.</div>}
      {!meal && data.meals.length > 0 && <div className="ops-empty">Choose the meal you are serving now.</div>}
      {meal && (
        <div className="ops-grid ops-grid--2" style={{ alignItems: "start" }}>
          <div className="ops-card">
            <h2 className="ops-h2">Serving: {meal}</h2>
            <p className="ops-muted" style={{ margin: "6px 0 14px" }}>Keep the camera on. {unlimited ? "Scan to check the pass is real. The same person can come back any number of times." : "Each scan counts one plate, and a pass works once for this meal."}</p>
            <QrScanner paused={paused} busy={busy} onCode={scan} onError={setError} onReset={clear} />
            <form className="ops-form" onSubmit={submit} style={{ marginTop: 16 }}>
              <label className="ops-field">
                <span>Or type the pass code</span>
                <input className="ops-input ops-mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="HS3-XXXXXXXXXXXX" autoCapitalize="characters" spellCheck={false} />
              </label>
              <button className="ops-btn" disabled={busy || !code.trim()}>{unlimited ? "Check pass" : "Count plate"}</button>
            </form>
          </div>
          <div className="ops-card" aria-live="polite">
            {error && <div className="ops-alert ops-alert--error">{error}</div>}
            {!verdict && !error && <div className="ops-empty">{busy ? "Checking…" : "Waiting for a scan…"}</div>}
            {verdict && (
              <div className="ops-form">
                <div className={`ops-verdict ops-verdict--${LOOK[verdict.result].css}`}>
                  <h3>{LOOK[verdict.result].title}</h3>
                  <p>{verdict.message}</p>
                </div>
                {verdict.name && (
                  <dl className="ops-kv">
                    <dt>Name</dt><dd style={{ fontSize: "1.3rem", fontWeight: 800 }}>{verdict.name}</dd>
                    <dt>Team</dt><dd>{verdict.team_code} · {verdict.team_name}</dd>
                  </dl>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
