"use client";

import { useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import FirstRoundCard from "./FirstRoundCard";
import { Notice } from "./shared";

type Data = {
  average: number | null;
  certificates: number;
  open: boolean;
  feedback: { id: number; name: string; team_code: string; rating: number; liked: string; improve: string; created_at: string }[];
};

export default function FeedbackTab({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Data>("admin/feedback").then(setData).catch((e) => setError(errorText(e)));
  }, []);

  const toggle = async () => {
    if (!data) return;
    setError("");
    try {
      const r = await api<{ certificates_open: boolean }>("admin/event", { method: "PATCH", body: { certificates_open: !data.open } });
      setData({ ...data, open: r.certificates_open });
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!data) return error ? <Notice kind="error">{error}</Notice> : <div className="ops-spinner" />;
  return (
    <>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      <FirstRoundCard isAdmin={isAdmin} />
      <div className={`ops-alert ${data.open ? "ops-alert--ok" : "ops-alert--warn"}`} style={{ marginBottom: 16 }}>
        <p style={{ margin: "0 0 10px" }}>
          {data.open
            ? "Feedback and certificates are open. Everyone who checked in can send feedback, then download their certificate."
            : "Feedback and certificates are closed. Open them when the event ends."}
        </p>
        {isAdmin && <button className="ops-btn ops-btn--sm" onClick={toggle}>{data.open ? "Close certificates" : "Open feedback & certificates"}</button>}
      </div>
      <div className="ops-grid ops-grid--stats" style={{ marginBottom: 16 }}>
        <div className="ops-stat"><b>{data.average ? data.average.toFixed(1) : "—"}</b><span>Average out of 5</span></div>
        <div className="ops-stat"><b>{data.feedback.length}</b><span>Responses</span></div>
        <div className="ops-stat"><b>{data.certificates}</b><span>Certificates issued</span></div>
      </div>
      <div className="ops-table-wrap">
        <table className="ops-table ops-table--cards">
          <thead><tr><th>Participant</th><th>Rating</th><th>Liked</th><th>To improve</th><th>Sent</th></tr></thead>
          <tbody>
            {data.feedback.map((f) => (
              <tr key={f.id}>
                <td data-label="Participant"><b>{f.name}</b><div className="ops-small ops-mono">{f.team_code}</div></td>
                <td data-label="Rating" aria-label={`${f.rating} out of 5`}>{"★".repeat(f.rating)}{"☆".repeat(5 - f.rating)}</td>
                <td data-label="Liked">{f.liked || "—"}</td>
                <td data-label="To improve">{f.improve || "—"}</td>
                <td data-label="Sent" className="ops-small">{formatDate(f.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.feedback.length === 0 && <div className="ops-empty">No feedback yet.</div>}
      </div>
    </>
  );
}
