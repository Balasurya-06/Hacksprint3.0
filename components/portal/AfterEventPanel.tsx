"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/api";
import { CERT_H, CERT_W, drawCertificate, type CertificateData } from "@/lib/certificate";

type After = { open: boolean; checked_in: boolean; feedback: { rating: number; liked: string; improve: string } | null };

/* After the event: short feedback first, then the certificate. */
export default function AfterEventPanel() {
  const [after, setAfter] = useState<After | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<After>("me/after").then(setAfter).catch((e) => setError(errorText(e)));
  }, []);

  if (!after) return <div className="ops-card">{error ? <div className="ops-alert ops-alert--error">{error}</div> : <div className="ops-spinner" aria-label="Loading" />}</div>;
  if (!after.open)
    return (
      <div className="ops-card">
        <h2 className="ops-h2" style={{ marginBottom: 8 }}>Opens after the event</h2>
        <p className="ops-muted">When HackSprint 3.0 ends, come back here, tell us how it went, and download your participation certificate. You need to have checked in at the gate with your entry pass.</p>
      </div>
    );
  if (!after.checked_in) return <div className="ops-alert ops-alert--warn">Certificates are only for participants who checked in at the venue. If you were there, contact the organisers.</div>;
  return after.feedback ? <CertificateCard /> : <FeedbackForm onSent={setAfter} />;
}

function FeedbackForm({ onSent }: { onSent: (a: After) => void }) {
  const [rating, setRating] = useState(0);
  const [liked, setLiked] = useState("");
  const [improve, setImprove] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSent(await api<After>("me/feedback", { body: { rating, liked, improve } }));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <form className="ops-card ops-card--accent ops-form" onSubmit={send}>
      <div>
        <h2 className="ops-h2">How was HackSprint 3.0?</h2>
        <p className="ops-small">It takes a minute. Your certificate unlocks right after.</p>
      </div>
      <fieldset className="ops-stars">
        <legend>Your rating</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={n <= rating ? "is-on" : ""}>
            <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} />
            <span aria-hidden="true">★</span>
            <span className="sr-only">{n} out of 5</span>
          </label>
        ))}
      </fieldset>
      <label className="ops-field">
        <span>What did you like most? (optional)</span>
        <textarea className="ops-textarea" maxLength={600} value={liked} onChange={(e) => setLiked(e.target.value)} />
      </label>
      <label className="ops-field">
        <span>What should we do better? (optional)</span>
        <textarea className="ops-textarea" maxLength={600} value={improve} onChange={(e) => setImprove(e.target.value)} />
      </label>
      {error && <div className="ops-alert ops-alert--error">{error}</div>}
      <button className="ops-btn ops-btn--primary" disabled={busy || !rating}>{busy ? "Sending…" : "Send and get my certificate"}</button>
    </form>
  );
}

function CertificateCard() {
  const [cert, setCert] = useState<CertificateData | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    api<CertificateData>("me/certificate").then(setCert).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!cert || !canvas) return;
    let alive = true;
    drawCertificate(canvas, cert)
      .then(() => alive && setReady(true))
      .catch(() => alive && setError("The certificate couldn't be drawn. Reload the page."));
    return () => {
      alive = false;
    };
  }, [cert]);

  const download = () =>
    canvasRef.current?.toBlob((blob) => {
      if (!blob || !cert) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `HackSprint3-Certificate-${cert.name.replace(/[^A-Za-z0-9]+/g, "-")}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, "image/png");

  return (
    <div className="ops-card ops-form">
      <h2 className="ops-h2">Your certificate</h2>
      {error && <div className="ops-alert ops-alert--error">{error}</div>}
      {!cert && !error && <div className="ops-spinner" aria-label="Loading certificate" />}
      {cert && (
        <>
          <canvas ref={canvasRef} width={CERT_W} height={CERT_H} className="ops-pass-canvas" aria-label={`Participation certificate for ${cert.name}`} />
          <div className="ops-actions" style={{ justifyContent: "center" }}>
            <button className="ops-btn ops-btn--primary" onClick={download} disabled={!ready}>Download certificate (PNG)</button>
          </div>
          <p className="ops-small" style={{ textAlign: "center" }}>
            Anyone can scan its QR code to check that it&apos;s genuine. Name spelt wrong? Contact the organisers before you share it.
          </p>
        </>
      )}
    </div>
  );
}
