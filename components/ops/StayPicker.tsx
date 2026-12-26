"use client";

import { STAY_AFTER, STAY_BEFORE, STAY_NIGHT_INR } from "@/lib/stay";

export type StayRoom = "" | "men" | "women";
/* dates null = nothing chosen yet, [] = no accommodation. */
export type StayChoice = { dates: string[] | null; room: StayRoom; arrival: string };
export const NO_CHOICE: StayChoice = { dates: null, room: "", arrival: "" };

export const stayBody = (c: StayChoice) => ({ stay_dates: c.dates || [], stay_room: c.room, stay_arrival: c.arrival });

const OPTIONS = [
  { dates: [], label: "No accommodation", hint: "Entry fee only" },
  { dates: [STAY_BEFORE], label: "4 February night", hint: "Before the event" },
  { dates: [STAY_AFTER], label: "6 February night", hint: "After the event, leave on 7 Feb morning" },
  { dates: [STAY_BEFORE, STAY_AFTER], label: "Both nights", hint: "4 and 6 February" },
];

/* One question with one answer, showing the total for each. `fee` = 0 when the entry fee is already paid.
   `taken` = nights already paid for. The arrival time is asked only for 4 February. */
export default function StayPicker({ value, onChange, fee, taken = [], arrivalOptional = false }: { value: StayChoice; onChange: (c: StayChoice) => void; fee: number; taken?: string[]; arrivalOptional?: boolean }) {
  const options = OPTIONS.filter((o) => (fee > 0 || o.dates.length > 0) && !o.dates.some((d) => taken.includes(d)));
  const picked = value.dates?.join();
  return (
    <>
      <div className="ops-choices" role="radiogroup" aria-label="Accommodation">
        {options.map((o) => (
          <label key={o.dates.join()} className={`ops-choice ${picked === o.dates.join() ? "is-on" : ""}`}>
            <input type="radio" name="stay" required checked={picked === o.dates.join()} onChange={() => onChange({ dates: o.dates, room: o.dates.length ? value.room : "", arrival: o.dates.includes(STAY_BEFORE) ? value.arrival : "" })} />
            <span>
              <b>{o.label}</b>
              <small>{o.hint}</small>
            </span>
            <em>₹{fee + STAY_NIGHT_INR * o.dates.length}</em>
          </label>
        ))}
      </div>
      {!!value.dates?.length && (
        <div className="ops-row">
          <label className="ops-field">
            <span>Accommodation for</span>
            <select className="ops-select" required value={value.room} onChange={(e) => onChange({ ...value, room: e.target.value as StayRoom })}>
              <option value="">Choose…</option>
              <option value="men">Men</option>
              <option value="women">Women</option>
            </select>
          </label>
          {value.dates.includes(STAY_BEFORE) && (
            <label className="ops-field">
              <span>{arrivalOptional ? "Reaches on 4 February at (if known)" : "Time you will reach on 4 February"}</span>
              <input className="ops-input" type="time" required={!arrivalOptional} value={value.arrival} onChange={(e) => onChange({ ...value, arrival: e.target.value })} />
            </label>
          )}
        </div>
      )}
    </>
  );
}
