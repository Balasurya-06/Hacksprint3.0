"use client";

import "@fontsource/allura/400.css";
import { useEffect, useRef, useState } from "react";
import { CERT_H, CERT_W, drawCertificate, type CertificateData } from "@/lib/certificate";

/* Preview and download of one certificate: used for finalists and for round 1. */
export default function CertificateView({ cert, onDownload }: { cert: CertificateData; onDownload?: () => void }) {
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `HackSprint3-${cert.round === "first" ? "Round1-" : ""}Certificate-${cert.name.replace(/[^A-Za-z0-9]+/g, "-")}.png`;
      a.click();
      onDownload?.();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, "image/png");

  return (
    <>
      {error && <div className="ops-alert ops-alert--error">{error}</div>}
      <canvas ref={canvasRef} width={CERT_W} height={CERT_H} className="ops-pass-canvas" style={{ width: "100%", height: "auto", aspectRatio: `${CERT_W} / ${CERT_H}` }} role="img" aria-label={`Participation certificate for ${cert.name}`} />
      <div className="ops-actions" style={{ justifyContent: "center" }}>
        <button type="button" className="ops-btn ops-btn--primary" onClick={download} disabled={!ready}>Download certificate (PNG)</button>
      </div>
      <p className="ops-small" style={{ textAlign: "center" }}>
        Anyone can scan its QR code to check that it&apos;s {cert.round === "first" ? "from us" : "genuine"}.{cert.round === "final" && " Name spelt wrong? Contact the organisers before you share it."}
      </p>
    </>
  );
}
