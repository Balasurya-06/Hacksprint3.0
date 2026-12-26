"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";

type Mail = {
  waiting: number;
  retrying: number;
  sent_24h: number;
  bulk_paused: boolean;
  failed: { id: number; to: string; subject: string; error: string; created_at: string }[];
};

/* What the mail queue is doing. Refreshes by itself while emails are waiting. */
export default function MailCard({ refreshKey }: { refreshKey: unknown }) {
  const [mail, setMail] = useState<Mail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api<Mail>("admin/mail")
        .then(setMail)
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  useEffect(() => {
    if (!mail?.waiting) return;
    const t = setTimeout(load, 10_000);
    return () => clearTimeout(t);
  }, [mail, load]);

  const retry = async () => {
    setBusy(true);
    setError("");
    try {
      setMail(await api<Mail>("admin/mail", { method: "POST" }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ops-card" style={{ margin: 0 }}>
      <h2 className="ops-h2" style={{ marginBottom: 12 }}>Emails</h2>
      {error && <div className="ops-alert ops-alert--error" style={{ marginBottom: 12 }}>{error}</div>}
      {mail && (
        <>
          <dl className="ops-kv">
            <dt>Waiting</dt><dd>{mail.waiting}{mail.retrying > 0 && ` (${mail.retrying} being retried)`}</dd>
            <dt>Sent</dt><dd>{mail.sent_24h} in the last 24 hours</dd>
            <dt>Failed</dt><dd>{mail.failed.length}</dd>
          </dl>
          {mail.bulk_paused && (
            <div className="ops-alert ops-alert--warn" style={{ marginTop: 12 }}>
              Invitations are paused to keep room for login codes under the mail account&apos;s daily limit. The rest go out by themselves as the limit frees up.
            </div>
          )}
          {mail.failed.length > 0 && (
            <>
              <ul className="ops-small" style={{ margin: "12px 0", paddingLeft: 18, maxHeight: 200, overflow: "auto", overflowWrap: "anywhere" }}>
                {mail.failed.map((f) => (
                  <li key={f.id}><b>{f.to}</b>: {f.subject} ({f.error || "no answer from the mail server"})</li>
                ))}
              </ul>
              <p className="ops-small">Usually a wrong address: correct it under Teams &amp; members and email the person again.</p>
              <button className="ops-btn ops-btn--sm" style={{ marginTop: 10 }} disabled={busy} onClick={retry}>{busy ? "Queueing…" : "Try all again"}</button>
            </>
          )}
        </>
      )}
    </div>
  );
}
