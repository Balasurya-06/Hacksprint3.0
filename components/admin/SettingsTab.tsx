"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, errorText, formatDate } from "@/lib/api";
import { Notice } from "./shared";

type Config = {
  results_published: boolean;
  payments_open_switch: boolean;
  team_edits_open_switch: boolean;
  checkin_open: boolean;
  fee_inr: number;
  payment_link: string;
  prefill_name_param: string;
  prefill_email_param: string;
  prefill_phone_param: string;
  prefill_team_param: string;
  payment_deadline: string | null;
  deadline_passed: boolean;
  announcement: string;
  updated_at: string;
};

/* ISO → value for <input type="datetime-local"> in the browser's timezone. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SettingsTab() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [form, setForm] = useState<Record<string, string | boolean | number>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const apply = (c: Config) => {
    setCfg(c);
    setForm({
      results_published: c.results_published,
      payments_open: c.payments_open_switch,
      team_edits_open: c.team_edits_open_switch,
      checkin_open: c.checkin_open,
      fee_inr: c.fee_inr,
      payment_link: c.payment_link,
      prefill_name_param: c.prefill_name_param,
      prefill_email_param: c.prefill_email_param,
      prefill_phone_param: c.prefill_phone_param,
      prefill_team_param: c.prefill_team_param,
      payment_deadline: toLocalInput(c.payment_deadline),
      announcement: c.announcement,
    });
  };

  useEffect(() => {
    api<{ config: Config }>("admin/config").then((r) => apply(r.config)).catch((e) => setError(errorText(e)));
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const deadline = form.payment_deadline ? new Date(String(form.payment_deadline)).toISOString() : null;
      const r = await api<{ config: Config }>("admin/config", { method: "PATCH", body: { ...form, payment_deadline: deadline } });
      apply(r.config);
      setMsg("Settings saved. Participants see the changes immediately.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!cfg) return error ? <Notice kind="error">{error}</Notice> : <div className="ops-spinner" />;

  const toggle = (key: string, label: string, help: string) => (
    <label className="ops-check" style={{ alignItems: "flex-start" }}>
      <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
      <span>
        <b>{label}</b>
        <br />
        <span className="ops-small">{help}</span>
      </span>
    </label>
  );
  const text = (key: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="ops-field">
      <span>{label}</span>
      <input className="ops-input" value={String(form[key] ?? "")} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
    </label>
  );

  const sample = (() => {
    try {
      const u = new URL(String(form.payment_link));
      const add = (k: unknown, v: string) => k && u.searchParams.set(String(k), v);
      add(form.prefill_name_param, "Arun Kumar");
      add(form.prefill_email_param, "arun@example.com");
      add(form.prefill_phone_param, "9876543210");
      add(form.prefill_team_param, "HS3-T001 Demo Team");
      return u.toString();
    } catch {
      return "";
    }
  })();

  return (
    <form onSubmit={save}>
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      {error && <Notice kind="error" onClose={() => setError("")}>{error}</Notice>}
      <div className="ops-grid ops-grid--2" style={{ alignItems: "start" }}>
        <div className="ops-card ops-form">
          <h2 className="ops-h2">Switches</h2>
          {toggle("results_published", "Publish results", "Shows shortlisted teams and the waitlist on /results. Participant login doesn't depend on this: members of shortlisted teams can always log in.")}
          {toggle("payments_open", "Accept payments", "Lets shortlisted members submit transaction IDs. Closes automatically after the deadline.")}
          {toggle("team_edits_open", "Allow team leads to edit members", "Off by default: participants are told not to change members without your permission. Turn on briefly only when you've approved changes (or edit members yourself under Teams). Closes at the deadline.")}
          {toggle("checkin_open", "Open gate check-in for coordinators", "The admin can always check people in; coordinators with the check-in permission only when this is on.")}
          <div className="ops-row">
            {text("payment_deadline", "Payment deadline", { type: "datetime-local" })}
            {text("fee_inr", "Fee per member (₹)", { type: "number", min: 1, max: 10000 })}
          </div>
          {cfg.deadline_passed && <div className="ops-alert ops-alert--warn">The deadline has passed. Payments and team edits are closed for participants.</div>}
          <label className="ops-field">
            <span>Announcement on every participant dashboard</span>
            <textarea className="ops-textarea" maxLength={2000} value={String(form.announcement ?? "")} onChange={(e) => setForm({ ...form, announcement: e.target.value })} placeholder="e.g. Reporting time is 8:00 AM at Main Block. Bring your college ID." />
          </label>
        </div>

        <div className="ops-card ops-form">
          <h2 className="ops-h2">College payment link</h2>
          {text("payment_link", "Payment page URL (https)", { type: "url", required: true })}
          <p className="ops-small">
            Use the full <code className="ops-mono">pages.razorpay.com/…</code> address if the short rzp.io link loses the prefilled details on redirect. Open the short link once in a browser and copy the final address.
          </p>
          <div className="ops-row">
            {text("prefill_name_param", "Name field")}
            {text("prefill_email_param", "Email field")}
            {text("prefill_phone_param", "Phone field")}
            {text("prefill_team_param", "Team field (optional)")}
          </div>
          <p className="ops-small">
            These are the field names on the payment page that we fill in. Leave one blank to skip it. Test with the link below: the details should appear already filled.
          </p>
          {sample && (
            <a className="ops-btn ops-btn--sm" href={sample} target="_blank" rel="noopener noreferrer">
              Test prefilled link ↗
            </a>
          )}
        </div>
      </div>
      <div className="ops-actions" style={{ marginTop: 18, justifyContent: "space-between" }}>
        <span className="ops-small">Last saved {formatDate(cfg.updated_at)}</span>
        <button className="ops-btn ops-btn--primary" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
      </div>
    </form>
  );
}
