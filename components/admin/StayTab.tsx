"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText } from "@/lib/api";
import { STAY_NIGHTS, stayNights } from "@/lib/stay";
import { Notice } from "./shared";

type Row = { id: number; men: number; women: number; dates: string[]; phone: string; note: string; team_code: string; team_name: string };
/* One person's payment that includes accommodation. */
type Person = { id: number; name: string; phone: string; team_code: string; team_name: string; dates: string[]; room: string; status: "pending" | "verified" };

export default function StayTab() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      api<{ requests: Row[]; people: Person[] }>("admin/stay")
        .then((r) => {
          setRows(r.requests);
          setPeople(r.people);
        })
        .catch((e) => setError(errorText(e))),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const beds = useMemo(() => {
    // Beds with a verified payment on each night, e.g. "12 / 8".
    const perNight = (room: string) =>
      STAY_NIGHTS.map((night) => people.filter((p) => p.status === "verified" && p.room === room && p.dates.includes(night.date)).length).join(" / ");
    return { men: perNight("men"), women: perNight("women") };
  }, [people]);

  if (!rows) return error ? <Notice kind="error">{error}</Notice> : <div className="ops-spinner" />;
  const pending = people.filter((p) => p.status === "pending").length;

  return (
    <>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      <div className="ops-grid ops-grid--stats" style={{ marginBottom: 16 }}>
        <div className={`ops-stat ${pending ? "ops-stat--warn" : ""}`}><b>{pending}</b><span>Waiting for verification</span></div>
        <div className="ops-stat"><b>{beds.men}</b><span>Men&apos;s beds paid (4 / 6 Feb)</span></div>
        <div className="ops-stat"><b>{beds.women}</b><span>Women&apos;s beds paid (4 / 6 Feb)</span></div>
        <div className="ops-stat ops-stat--good"><b>{people.filter((p) => p.status === "verified").length}</b><span>Verified payments</span></div>
      </div>
      <h2 className="ops-h2">Who has paid ({people.length})</h2>
      <p className="ops-small" style={{ margin: "4px 0 12px" }}>From the payments people submitted. Give a bed only when the payment is verified.</p>
      <div className="ops-table-wrap" style={{ marginBottom: 28 }}>
        <table className="ops-table ops-table--cards">
          <thead><tr><th>Person</th><th>Team</th><th>Nights</th><th>For</th><th>Payment</th></tr></thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <td data-label="Person"><b>{p.name}</b><div className="ops-small"><a className="ops-link" href={`tel:${p.phone}`}>{p.phone}</a></div></td>
                <td data-label="Team">{p.team_name}<div className="ops-small ops-mono">{p.team_code}</div></td>
                <td data-label="Nights">{stayNights(p.dates)}</td>
                <td data-label="For">{p.room === "women" ? "Women" : "Men"}</td>
                <td data-label="Payment"><span className={`ops-badge ops-badge--${p.status}`}>{p.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        {people.length === 0 && <div className="ops-empty">Nobody has paid for accommodation yet.</div>}
      </div>
      {/* Requests sent through the old form, if there were any. New ones can't be sent. */}
      {rows.length > 0 && (
        <details>
          <summary className="ops-link" style={{ cursor: "pointer" }}>Requests from the old form ({rows.length})</summary>
          <p className="ops-small" style={{ margin: "8px 0" }}>These are not payments. Ask these teams to pay and choose their nights in the portal.</p>
          {rows.map((r) => (
            <p key={r.id} style={{ margin: "0 0 8px" }}>
              <b>{r.team_name}</b> ({r.team_code}): {r.men} men, {r.women} women, night of {stayNights(r.dates)} · <a className="ops-link" href={`tel:${r.phone}`}>{r.phone}</a>
              {r.note && <span className="ops-small"> · {r.note}</span>}
            </p>
          ))}
        </details>
      )}
    </>
  );
}

