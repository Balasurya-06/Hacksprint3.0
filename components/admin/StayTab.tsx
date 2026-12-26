"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";
import { arrivalText, STAY_BEFORE, STAY_NIGHTS, stayNights } from "@/lib/stay";
import { Notice } from "./shared";

type Row = { id: number; men: number; women: number; dates: string[]; phone: string; note: string; team_code: string; team_name: string };
/* One person's payment that includes accommodation. */
type Person = { id: number; name: string; phone: string; team_code: string; team_name: string; dates: string[]; room: string; arrival: string; status: "pending" | "verified" };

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

  if (!rows) return error ? <Notice kind="error">{error}</Notice> : <div className="ops-spinner" />;
  return (
    <>
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      {STAY_NIGHTS.map((night) => {
        const first = night.date === STAY_BEFORE;
        // Earliest arrival first; people who gave no time go last.
        const list = people.filter((p) => p.dates.includes(night.date)).sort((a, b) => (first ? (a.arrival || "99").localeCompare(b.arrival || "99") : 0));
        const beds = (room: string) => list.filter((p) => p.status === "verified" && p.room === room).length;
        const pending = list.filter((p) => p.status === "pending").length;
        return (
          <section key={night.date} className="ops-card" style={{ marginBottom: 18 }}>
            <div className="ops-card-head">
              <div>
                <h2 className="ops-h2">{night.label}</h2>
                <p className="ops-muted" style={{ margin: 0 }}>{night.hint}</p>
              </div>
              <p style={{ margin: 0 }}>
                Beds to give: <b>{beds("men")} men</b>, <b>{beds("women")} women</b>
                {pending > 0 && <span style={{ color: "#ffd34d" }}> · {pending} payment{pending > 1 ? "s" : ""} still to check</span>}
              </p>
            </div>
            {list.length > 0 ? (
              <div className="ops-table-wrap">
                <table className="ops-table ops-table--cards">
                  <thead><tr>{first && <th>Reaches at</th>}<th>Name</th><th>Phone</th><th>Team</th><th>For</th><th>Payment</th></tr></thead>
                  <tbody>
                    {list.map((p) => (
                      <tr key={p.id}>
                        {first && <td data-label="Reaches at"><b>{p.arrival ? arrivalText(p.arrival) : "Not given"}</b></td>}
                        <td data-label="Name"><b>{p.name}</b></td>
                        <td data-label="Phone"><a className="ops-link" href={`tel:${p.phone}`}>{p.phone}</a></td>
                        <td data-label="Team">{p.team_name}</td>
                        <td data-label="For">{p.room === "women" ? "Women" : "Men"}</td>
                        <td data-label="Payment"><span className={`ops-badge ops-badge--${p.status}`}>{p.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="ops-muted" style={{ margin: 0 }}>Nobody has chosen this night yet.</p>
            )}
          </section>
        );
      })}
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

