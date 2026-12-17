"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { api, errorText } from "@/lib/api";
import type { CertificateData } from "@/lib/certificate";
import CertificateView from "./CertificateView";

export default function FirstRoundCertificate() {
  const [name, setName] = useState("");
  const [team, setTeam] = useState("");
  const [cert, setCert] = useState<CertificateData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const find = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setCert(await api<CertificateData>("certificates/first-round", { body: { name, team_name: team } }));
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
        Thank you for sending us your idea. If your team wasn&apos;t selected for the final round, enter your name and team name to download your round 1 certificate.
      </p>
      {cert ? (
        <div className="ops-card ops-form">
          <h2 className="ops-h2">Well done, {cert.name}</h2>
          <CertificateView cert={cert} onDownload={() => void api(`certificates/first-round/${cert.code}/downloaded`, { method: "POST" }).catch(() => {})} />
          <button type="button" className="ops-btn" onClick={() => setCert(null)}>Change the name or team</button>
        </div>
      ) : (
        <form className="ops-card ops-card--accent ops-form" onSubmit={find}>
          <label className="ops-field">
            <span>Your full name</span>
            <input className="ops-input" autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="ops-field">
            <span>Team name</span>
            <input className="ops-input" required minLength={2} maxLength={80} value={team} onChange={(e) => setTeam(e.target.value)} />
          </label>
          <p className="ops-small">Type them exactly as they should appear on the certificate.</p>
          {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
          <button className="ops-btn ops-btn--primary" disabled={busy}>{busy ? "Making it…" : "Get my certificate"}</button>
        </form>
      )}
      <p className="ops-small" style={{ marginTop: 16 }}>
        Selected for the final round? Your certificate will be in the <Link className="ops-link" href="/portal">participant dashboard</Link> after the event. Need help?{" "}
        <Link className="ops-link" href="/contact">Contact the organisers</Link>.
      </p>
    </div>
  );
}
