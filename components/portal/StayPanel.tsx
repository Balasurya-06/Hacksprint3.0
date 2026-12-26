"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { STAY_BADGE, STAY_BEFORE, STAY_LABEL, STAY_NIGHTS, stayNights, type Stay } from "@/lib/stay";

const NEXT_STEP: Record<Stay["status"], string> = {
  requested: "We've got your request. Each person staying pays for their own nights in this dashboard.",
  arranged: "Your stay is arranged. Each person staying pays for their own nights in this dashboard, on the official link.",
  paid: "Your stay is confirmed and paid. See you at KAHE!",
  declined: "We couldn't arrange this. Call an official number if you still need help.",
};

/* One request per team: any member can send, change or cancel it until it's arranged. */
export default function StayPanel({ phone, teamSize }: { phone: string; teamSize: number }) {
  const [stay, setStay] = useState<Stay | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ men: "0", women: "0", dates: [] as string[], arrive_at: "2027-02-04T18:00", phone, note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ stay: Stay | null }>("me/stay")
      .then((r) => {
        setStay(r.stay);
        setLoaded(true);
      })
      .catch((e) => setError(errorText(e)));
  }, []);

  const set = (k: Exclude<keyof typeof form, "dates">) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const toggleNight = (date: string) =>
    setForm({ ...form, dates: form.dates.includes(date) ? form.dates.filter((d) => d !== date) : [...form.dates, date] });
  const before = form.dates.includes(STAY_BEFORE);
  const people = Number(form.men) + Number(form.women);

  const run = async (fn: () => Promise<{ stay: Stay | null }>) => {
    setBusy(true);
    setError("");
    try {
      setStay((await fn()).stay);
      setEditing(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    return run(() => api("me/stay", { body: form }));
  };

  const edit = () => {
    if (!stay) return;
    // Show the saved time in IST, which is what the server reads it as.
    const ist = new Date(new Date(stay.arrive_at).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16);
    const arrive_at = stay.dates.includes(STAY_BEFORE) ? ist : "2027-02-04T18:00";
    setForm({ men: String(stay.men), women: String(stay.women), dates: stay.dates, arrive_at, phone: stay.phone, note: stay.note });
    setEditing(true);
  };

  if (!loaded) return <div className="ops-card">{error ? <div className="ops-alert ops-alert--error">{error}</div> : <div className="ops-spinner" aria-label="Loading" />}</div>;

  if (stay && !editing) {
    const open = stay.status === "requested" || stay.status === "declined";
    return (
      <div className="ops-card ops-card--accent">
        <div className="ops-card-head">
          <h2 className="ops-h2">Your team&apos;s request</h2>
          <span className={`ops-badge ops-badge--${STAY_BADGE[stay.status]}`}>{STAY_LABEL[stay.status]}</span>
        </div>
        <p>{NEXT_STEP[stay.status]}</p>
        {stay.reply && <div className="ops-alert" style={{ margin: "12px 0" }}><b>From the organisers:</b> {stay.reply}</div>}
        <dl className="ops-kv" style={{ margin: "14px 0" }}>
          <dt>People</dt><dd>{stay.men} men, {stay.women} women</dd>
          <dt>Nights</dt><dd>{stayNights(stay.dates)}</dd>
          {stay.dates.includes(STAY_BEFORE) && <><dt>Arriving</dt><dd>{formatDate(stay.arrive_at)}</dd></>}
          <dt>Phone</dt><dd>{stay.phone}</dd>
          {stay.note && <><dt>Note</dt><dd>{stay.note}</dd></>}
          <dt>Sent by</dt><dd>{stay.requested_by || "—"}</dd>
        </dl>
        {error && <div className="ops-alert ops-alert--error" style={{ marginBottom: 12 }}>{error}</div>}
        {open && (
          <div className="ops-actions">
            <button className="ops-btn" onClick={edit} disabled={busy}>Change request</button>
            <button className="ops-btn ops-btn--danger" disabled={busy} onClick={() => window.confirm("Cancel your team's accommodation request?") && run(() => api("me/stay", { method: "DELETE" }))}>Cancel request</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <form className="ops-card ops-card--accent ops-form" onSubmit={send}>
      <div>
        <h2 className="ops-h2">{stay ? "Change your request" : "Request accommodation"}</h2>
        <p className="ops-small">One request for your whole team, so we know how many are coming and when. It isn&apos;t a payment: each person pays for their own nights above.</p>
      </div>
      <div className="ops-row">
        <label className="ops-field">
          <span>How many men?</span>
          <input className="ops-input" type="number" inputMode="numeric" min={0} max={teamSize} required value={form.men} onChange={set("men")} />
        </label>
        <label className="ops-field">
          <span>How many women?</span>
          <input className="ops-input" type="number" inputMode="numeric" min={0} max={teamSize} required value={form.women} onChange={set("women")} />
        </label>
      </div>
      <div className="ops-field" role="group" aria-labelledby="stay-nights">
        <span id="stay-nights">Which nights do you need? Choose one or both</span>
        <div className="ops-perm-grid">
          {STAY_NIGHTS.map((n) => (
            <label key={n.date} className="ops-check">
              <input type="checkbox" checked={form.dates.includes(n.date)} onChange={() => toggleNight(n.date)} />
              <span><b>{n.label}</b><br />{n.hint}</span>
            </label>
          ))}
        </div>
        <p className="ops-small">Accommodation is available only on these two nights. The night of 5 February is the hackathon itself.</p>
      </div>
      {before && (
        <label className="ops-field">
          <span>When will you arrive?</span>
          <input className="ops-input" type="datetime-local" required min="2027-02-04T00:00" max="2027-02-05T09:00" value={form.arrive_at} onChange={set("arrive_at")} />
        </label>
      )}
      <div className="ops-row">
        <label className="ops-field">
          <span>Phone number we should call</span>
          <input className="ops-input" type="tel" inputMode="tel" required maxLength={15} value={form.phone} onChange={set("phone")} />
        </label>
        <label className="ops-field">
          <span>Anything we should know? (optional)</span>
          <input className="ops-input" maxLength={300} value={form.note} onChange={set("note")} placeholder="e.g. Arriving by a late train" />
        </label>
      </div>
      {people > teamSize && <div className="ops-alert ops-alert--warn">Your team has {teamSize} {teamSize === 1 ? "member" : "members"}, so ask for {teamSize} at most.</div>}
      {error && <div className="ops-alert ops-alert--error">{error}</div>}
      <div className="ops-actions">
        <button className="ops-btn ops-btn--primary" disabled={busy || !form.dates.length || people < 1 || people > teamSize}>{busy ? "Sending…" : "Send request"}</button>
        {stay && <button type="button" className="ops-btn" onClick={() => setEditing(false)}>Back</button>}
      </div>
    </form>
  );
}
