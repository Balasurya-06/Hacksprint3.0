"use client";

import { STAY_NIGHT_INR, STAY_NIGHTS } from "@/lib/stay";

export type StayRoom = "" | "men" | "women";

/* Nights + men's / women's accommodation. Used when paying, and when an organiser records a payment. */
export default function StayPicker({ dates, room, onChange, taken = [] }: { dates: string[]; room: StayRoom; onChange: (dates: string[], room: StayRoom) => void; taken?: string[] }) {
  const toggle = (date: string) => onChange(dates.includes(date) ? dates.filter((d) => d !== date) : [...dates, date].sort(), room);
  return (
    <>
      <div className="ops-perm-grid" role="group" aria-label="Accommodation nights">
        {STAY_NIGHTS.map((n) => {
          const paid = taken.includes(n.date);
          return (
            <label key={n.date} className="ops-check">
              <input type="checkbox" checked={paid || dates.includes(n.date)} disabled={paid} onChange={() => toggle(n.date)} />
              <span>
                <b>{n.label}</b> · ₹{STAY_NIGHT_INR}
                <br />
                {paid ? "Payment already submitted" : n.hint}
              </span>
            </label>
          );
        })}
      </div>
      {dates.length > 0 && (
        <label className="ops-field">
          <span>Accommodation for</span>
          <select className="ops-select" required value={room} onChange={(e) => onChange(dates, e.target.value as StayRoom)}>
            <option value="">Choose…</option>
            <option value="men">Men</option>
            <option value="women">Women</option>
          </select>
        </label>
      )}
    </>
  );
}
