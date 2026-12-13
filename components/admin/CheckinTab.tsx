"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/api";

type Verdict = {
  result: "valid" | "checked_in" | "already" | "blocked" | "invalid";
  message: string;
  code?: string;
  name?: string;
  college?: string;
  team_code?: string;
  team_name?: string;
};

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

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
  const [camera, setCamera] = useState<"off" | "on" | "unsupported">("off");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pausedRef = useRef(false);

  const lookup = useCallback(async (raw: string, commit = false) => {
    const value = raw.trim();
    if (!value) return;
    setBusy(true);
    setError("");
    try {
      const v = await api<Verdict>("admin/checkin", { body: { code: value, commit } });
      setVerdict(v);
      setCode(v.code || value);
      if (navigator.vibrate) navigator.vibrate(v.result === "valid" || v.result === "checked_in" ? 80 : [200, 100, 200]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamera((c) => (c === "unsupported" ? c : "off"));
  }, []);

  const startCamera = async () => {
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      setCamera("unsupported");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      streamRef.current = stream;
      setCamera("on");
      pausedRef.current = false;
      requestAnimationFrame(async () => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        const detector = new Ctor({ formats: ["qr_code"] });
        const tick = async () => {
          if (!streamRef.current) return;
          if (!pausedRef.current && video.readyState >= 2) {
            try {
              const found = await detector.detect(video);
              if (found[0]?.rawValue) {
                pausedRef.current = true;
                await lookup(found[0].rawValue);
              }
            } catch {
              /* frame not ready */
            }
          }
          setTimeout(tick, 250);
        };
        tick();
      });
    } catch {
      setError("Camera permission was denied. Type the pass code instead.");
      setCamera("off");
    }
  };

  useEffect(() => stopCamera, [stopCamera]);

  const next = () => {
    setVerdict(null);
    setCode("");
    pausedRef.current = false;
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
          {!isAdmin && " Check-in must be switched on by the admin in Settings."}
        </p>
        {camera === "on" ? (
          <>
            <div className="ops-scan"><video ref={videoRef} playsInline muted /></div>
            <div className="ops-actions" style={{ justifyContent: "center", marginTop: 12 }}>
              <button className="ops-btn" onClick={stopCamera}>Stop camera</button>
            </div>
          </>
        ) : (
          <button className="ops-btn ops-btn--primary ops-btn--block" onClick={startCamera}>📷 Start camera scanner</button>
        )}
        {camera === "unsupported" && <div className="ops-alert ops-alert--warn" style={{ marginTop: 12 }}>This browser can&apos;t scan QR codes. Use Chrome on Android, or type the code below.</div>}
        <form className="ops-form" onSubmit={submit} style={{ marginTop: 16 }}>
          <label className="ops-field">
            <span>Or type the pass code</span>
            <input className="ops-input ops-mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="HS3-XXXXXXXXXXXX" autoCapitalize="characters" spellCheck={false} />
          </label>
          <button className="ops-btn" disabled={busy || !code.trim()}>Look up</button>
        </form>
      </div>

      <div className="ops-card">
        {error && <div className="ops-alert ops-alert--error" style={{ marginBottom: 12 }}>{error}</div>}
        {!verdict ? (
          <div className="ops-empty">Waiting for a scan…</div>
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
