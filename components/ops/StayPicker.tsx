"use client";

import { STAY_BEFORE, STAY_NIGHT_INR, STAY_NIGHTS } from "@/lib/stay";

export type StayRoom = "" | "men" | "women";
/* `dates` stays empty until a date is picked for "1 day". */
export type StayChoice = { days: 0 | 1 | 2; dates: string[]; room: StayRoom; arrival: string };
export const NO_CHOICE: StayChoice = { days: 0, dates: [], room: "", arrival: "" };

export const stayReady = (c: StayChoice) => c.dates.length === c.days && (c.days === 0 || c.room !== "");
export const stayBody = (c: StayChoice) => ({ stay_dates: c.dates, stay_room: c.room, stay_arrival: c.arrival });

/* The same list as the college's payment page: entry fee, 1 day, 2 days. `fee` = 0 when the entry fee is
   already paid. `taken` = nights already paid for. The arrival time is asked only for 4 February. */
export default function StayPicker({ value, onChange, fee, taken = [], arrivalOptional = false }: { value: StayChoice; onChange: (c: StayChoice) => void; fee: number; taken?: string[]; arrivalOptional?: boolean }) {
  const free = STAY_NIGHTS.filter((n) => !taken.includes(n.date));
  const setDates = (days: StayChoice["days"], dates: string[]) => onChange({ days, dates, room: days ? value.room : "", arrival: dates.includes(STAY_BEFORE) ? value.arrival : "" });
  const toggle = (days: 1 | 2) => {
    if (value.days === days) return setDates(0, []);
    setDates(days, days === free.length ? free.map((n) => n.date) : []);
  };

  const item = (days: 1 | 2, label: string) => (
    <label className={`ops-choice ${value.days === days ? "is-on" : ""}`}>
      <input type="checkbox" checked={value.days === days} required={fee === 0 && value.days === 0} onChange={() => toggle(days)} />
      <span>
        <b>{label}</b>
        <small>Per student, only if you need it</small>
      </span>
      <em>₹{STAY_NIGHT_INR * days}</em>
    </label>
  );

  const more = (
    <div className="ops-choice-more">
      {value.days === 1 && (
        <fieldset>
          <legend>Which date?</legend>
          <div className="ops-row">
            {free.map((n) => (
              <label key={n.date} className="ops-check">
                <input type="radio" name="stay-date" required checked={value.dates[0] === n.date} onChange={() => setDates(1, [n.date])} />
                <span><b>{n.label}</b><br />{n.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {value.days === 2 && <p>✓ Both dates: <b>night of 4 February</b> and <b>night of 6 February</b></p>}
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
    </div>
  );

  return (
    <div className="ops-choices" role="group" aria-label="What was paid for">
      {fee > 0 && (
        <label className="ops-choice is-on">
          <input type="checkbox" checked disabled readOnly />
          <span>
            <b>Entry fee</b>
            <small>Per student, for everyone</small>
          </span>
          <em>₹{fee}</em>
        </label>
      )}
      {item(1, "Accommodation, 1 day")}
      {value.days === 1 && more}
      {free.length === 2 && item(2, "Accommodation, 2 days")}
      {value.days === 2 && more}
      <p className="ops-choice-total">Total paid <b>₹{fee + STAY_NIGHT_INR * value.days}</b></p>
    </div>
  );
}
