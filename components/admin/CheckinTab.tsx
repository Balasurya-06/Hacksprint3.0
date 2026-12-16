"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText } from "@/lib/api";
import QrScanner from "./QrScanner";

type Verdict = {
  result: "valid" | "checked_in" | "already" | "blocked" | "invalid";
  message: string;
  code?: string;
  name?: string;
  college?: string;
  team_code?: string;
  team_name?: string;
};

type GateCfg = { config: { checkin_open: boolean } };

const TITLES: Record<Verdict["result"], string> = {
  valid: "Valid pass",
  checked_in: "Checked in ✓",
  already: "Already used",
  blocked: "Not allowed",
  invalid: "Invalid pass",
};

export default function CheckinTab({ isAdmin }: { isAdmin: boolean }) {
  const [code, setCode] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gateOpen, setGateOpen] = useState<boolean | null>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    if (isAdmin) api<GateCfg>("admin/config").then((r) => setGateOpen(r.config.checkin_open)).catch(() => undefined);
  }, [isAdmin]);

  const toggleGate = async () => {
    try {
      const r = await api<GateCfg>("admin/config", { method: "PATCH", body: { checkin_open: !gateOpen } });
      setGateOpen(r.config.checkin_open);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const lastRef = useRef<{ raw: string; commit: boolean } | null>(null);
  const lookup = useCallback(async (raw: string, commit = false) => {
    const value = raw.trim();
    if (!value) return;
    pausedRef.current = true;
    setBusy(true);
    setError("");
    lastRef.current = { raw: value, commit };
    const send = () => api<Verdict>("admin/checkin", { body: { code: value, commit } });
    try {
      // Venue networks drop out: a look-up changes nothing, so quietly try it once more.
      const v = await send().catch((e) => {
        if (!commit && e instanceof ApiError && (e.status === 0 || e.status >= 500)) return send();
        throw e;
      });
      setVerdict(v);
      setCode(v.code || value);
      navigator.vibrate?.(v.result === "valid" || v.result === "checked_in" ? 80 : [200, 100, 200]);
    } catch (e) {
      setVerdict(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const retry = () => {
    if (lastRef.current) lookup(lastRef.current.raw, lastRef.current.commit);
  };

  // On a phone the result (or error) sits below the camera: bring it into view once it's drawn.
  useEffect(() => {
    if (verdict || error) resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [verdict, error]);

  const reset = () => {
    lastRef.current = null;
    pausedRef.current = false;
    setError("");
    setVerdict(null);
  };

  const next = () => {
    setVerdict(null);
    setError("");
    setCode("");
    pausedRef.current = false;
    scanRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    lookup(code);
  };

  return (
    <div className="ops-grid ops-grid--2" style={{ alignItems: "start" }}>
      <div className="ops-card">
        <h2 className="ops-h2">Scan entry pass</h2>
        <p className="ops-muted" style={{ margin: "6px 0 14px" }}>
          Scan the QR on the participant&apos;s pass, check their college ID card matches the name, then confirm entry. Each pass works once.
          {!isAdmin && " The admin has to open check-in for coordinators first."}
        </p>
        {isAdmin && gateOpen !== null && (
          <div className={`ops-alert ${gateOpen ? "ops-alert--ok" : "ops-alert--warn"}`} style={{ marginBottom: 14 }}>
            <p style={{ margin: "0 0 10px" }}>{gateOpen ? "Coordinators can scan passes now." : "Coordinators can't scan yet: check-in is closed for them."}</p>
            <button className="ops-btn ops-btn--sm" onClick={toggleGate}>{gateOpen ? "Close check-in" : "Open check-in for coordinators"}</button>
          </div>
        )}
        <div ref={scanRef}>
          <QrScanner paused={pausedRef} busy={busy} onCode={lookup} onError={setError} onReset={reset} />
        </div>
        <form className="ops-form" onSubmit={submit} style={{ marginTop: 16 }}>
          <label className="ops-field">
            <span>Or type the pass code</span>
            <input className="ops-input ops-mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="HS3-XXXXXXXXXXXX" autoCapitalize="characters" spellCheck={false} />
          </label>
          <button className="ops-btn" disabled={busy || !code.trim()}>Look up</button>
        </form>
      </div>

      <div className="ops-card" ref={resultRef} style={{ scrollMarginTop: 90 }}>
        {error && <div className="ops-alert ops-alert--error" style={{ marginBottom: 12 }}>{error}</div>}
        {!verdict ? (
          <div className="ops-empty">
            {busy ? "Checking…" : error ? (
              <div className="ops-actions" style={{ justifyContent: "center" }}>
                <button className="ops-btn ops-btn--primary" onClick={retry}>Try again</button>
                <button className="ops-btn" onClick={next}>Scan again</button>
              </div>
            ) : "Waiting for a scan…"}
          </div>
        ) : (
          <div className="ops-form">
            <div className={`ops-verdict ops-verdict--${verdict.result}`}>
              <h3>{TITLES[verdict.result]}</h3>
              <p>{verdict.message}</p>
            </div>
            {verdict.name && (
              <dl className="ops-kv">
                <dt>Name</dt><dd style={{ fontSize: "1.3rem", fontWeight: 800 }}>{verdict.name}</dd>
                <dt>College</dt><dd>{verdict.college || "—"}</dd>
                <dt>Team</dt><dd>{verdict.team_code} · {verdict.team_name}</dd>
                <dt>Pass</dt><dd className="ops-mono">{verdict.code}</dd>
              </dl>
            )}
            <div className="ops-actions">
              {verdict.result === "valid" && (
                <button className="ops-btn ops-btn--good" disabled={busy} onClick={() => lookup(verdict.code || code, true)}>
                  ✓ ID checked: confirm entry
                </button>
              )}
              <button className="ops-btn" onClick={next}>Next person</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
