"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { api, errorText } from "@/lib/api";
import type { CertificateData } from "@/lib/certificate";
import CertificateView from "./CertificateView";

export default function FirstRoundCertificate() {
  const [email, setEmail] = useState("");
  const [cert, setCert] = useState<CertificateData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const find = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setCert(await api<CertificateData>("certificates/first-round", { body: { email } }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ops-shell ops-shell--narrow">
      <p className="ops-eyebrow">HackSprint 3.0 · Round 1</p>
      <h1 className="ops-h1">
        Your participation <span className="hs-accent">certificate</span>
      </h1>
      <p className="ops-muted" style={{ margin: "10px 0 18px" }}>
        Thank you for sending us your idea. If your team wasn&apos;t selected for the final round, download your round 1 certificate here.
      </p>
      {cert ? (
        <div className="ops-card ops-form">
          <h2 className="ops-h2">Well done, {cert.name}</h2>
          <CertificateView cert={cert} />
          <button type="button" className="ops-btn" onClick={() => setCert(null)}>Get a teammate&apos;s certificate</button>
        </div>
      ) : (
        <form className="ops-card ops-card--accent ops-form" onSubmit={find}>
          <label className="ops-field">
            <span>Email you registered with</span>
            <input className="ops-input" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          <p className="ops-small">Each team member uses their own email from the Devfolio registration.</p>
          {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
          <button className="ops-btn ops-btn--primary" disabled={busy}>{busy ? "Finding…" : "Get my certificate"}</button>
        </form>
      )}
      <p className="ops-small" style={{ marginTop: 16 }}>
        Selected for the final round? Your certificate will be in the <Link className="ops-link" href="/portal">participant dashboard</Link> after the event. Need help?{" "}
        <Link className="ops-link" href="/contact">Contact the organisers</Link>.
      </p>
    </div>
  );
}
