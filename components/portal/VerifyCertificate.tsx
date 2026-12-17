"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError, errorText, formatDate } from "@/lib/api";
import type { CertificateData } from "@/lib/certificate";

type State = { kind: "loading" } | { kind: "ok"; cert: CertificateData } | { kind: "bad" } | { kind: "error"; message: string };

export default function VerifyCertificate() {
  const code = (useSearchParams().get("code") || "").trim();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    if (!code) return;
    api<CertificateData>(`certificates/${encodeURIComponent(code)}`)
      .then((cert) => setState({ kind: "ok", cert }))
      .catch((e) => setState(e instanceof ApiError && e.status === 404 ? { kind: "bad" } : { kind: "error", message: errorText(e) }));
  }, [code]);

  return (
    <div className="ops-shell ops-shell--narrow">
      <p className="ops-eyebrow">HackSprint 3.0</p>
      <h1 className="ops-h1">Certificate check</h1>
      {!code && (
        <form className="ops-card ops-form" action="/verify" style={{ marginTop: 18 }}>
          <label className="ops-field">
            <span>Certificate code</span>
            <input className="ops-input ops-mono" name="code" required maxLength={20} placeholder="HS3C-XXXXXXXXXX" autoCapitalize="characters" />
          </label>
          <button className="ops-btn ops-btn--primary">Check</button>
        </form>
      )}
      {code && state.kind === "loading" && <div className="ops-spinner" aria-label="Checking" />}
      {state.kind === "ok" && (
        <div className="ops-card" style={{ marginTop: 18 }}>
          <div className="ops-verdict ops-verdict--checked_in">
            <h2 className="ops-h2">{state.cert.round === "first" ? "Round 1 certificate ✓" : "Genuine certificate ✓"}</h2>
            <p>{state.cert.round === "first" ? "Downloaded from hacksprint.tech. The participant entered the name and team themselves." : "Issued by the HackSprint 3.0 organisers."}</p>
          </div>
          <dl className="ops-kv" style={{ marginTop: 18 }}>
            <dt>Name</dt><dd><b>{state.cert.name}</b></dd>
            <dt>College</dt><dd>{state.cert.college || "—"}</dd>
            <dt>Team</dt><dd>{state.cert.team_name || "—"}</dd>
            <dt>Event</dt><dd>{state.cert.round === "first" ? "Round 1, idea submission" : "Final round, 5–6 February 2027"}</dd>
            <dt>Issued</dt><dd>{formatDate(state.cert.issued_at, false)}</dd>
            <dt>Code</dt><dd className="ops-mono">{state.cert.code}</dd>
          </dl>
        </div>
      )}
      {state.kind === "bad" && (
        <div className="ops-card" style={{ marginTop: 18 }}>
          <div className="ops-verdict ops-verdict--invalid">
            <h2 className="ops-h2">Not found</h2>
            <p>We never issued a certificate with the code <b className="ops-mono">{code}</b>. Check it for typing mistakes.</p>
          </div>
          <p className="ops-small" style={{ marginTop: 14 }}><Link className="ops-link" href="/contact">Contact the organisers</Link> if you think this is wrong.</p>
        </div>
      )}
      {state.kind === "error" && <div className="ops-alert ops-alert--error" style={{ marginTop: 18 }}>{state.message}</div>}
    </div>
  );
}
