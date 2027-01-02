"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api, errorText } from "@/lib/api";

/* login → dashboard, or the one-time setup: email → code → password → dashboard.
   First time and forgot password are the same steps with different words. */
type Step = "login" | "email" | "code" | "password";
type Next = { next: "dashboard" | "code" | "password" };

const RESEND_SECONDS = 60;
const TITLE: Record<Step, string> = { login: "Log in", email: "Get a code", code: "Check your email", password: "Choose your password" };

export default function LoginCard({ onLoggedIn, initialError }: { onLoggedIn: () => Promise<boolean>; initialError: string }) {
  const [step, setStep] = useState<Step>("login");
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [code, setCode] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState("");
  const [wait, setWait] = useState(0); // seconds until another code can be asked for

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const go = (to: Step) => {
    setStep(to);
    setError("");
    setInfo("");
    setCode("");
    setPassword("");
    setRepeat("");
    setShow(false);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const follow = async (next: Next["next"]) => {
    if (next === "dashboard") {
      if (!(await onLoggedIn())) throw new Error("We couldn't open your dashboard. Please try again.");
      return;
    }
    if (next === "code") setWait(RESEND_SECONDS);
    go(next);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (step === "login") return follow((await api<Next>("auth/login", { body: { email, password } })).next);
      if (step === "email") return follow((await api<Next>("auth/code", { body: { email } })).next);
      if (step === "code") return follow((await api<Next>("auth/code/verify", { body: { email, code } })).next);
      if (password !== repeat) throw new Error("The two passwords are different.");
      return follow((await api<Next>("auth/password", { body: { password } })).next);
    });
  };

  const resend = () =>
    run(async () => {
      await api("auth/code", { body: { email } });
      setWait(RESEND_SECONDS);
      setInfo("Asked for a new code. Use the one in the latest email.");
    });

  const askCode = (isForgot: boolean) => {
    setForgot(isForgot);
    go("email");
  };

  return (
    <div className="ops-card ops-card--accent">
      <p className="ops-eyebrow">Final round · Participant portal</p>
      <h1 className="ops-h1" style={{ fontSize: "clamp(2rem, 6vw, 2.8rem)" }}>
        {step === "email" && forgot ? "Forgot password" : TITLE[step]}
      </h1>
      <form className="ops-form" onSubmit={submit} style={{ marginTop: 14 }}>
        <p className="ops-muted">
          {step === "login" && (
            <>
              Every member of a <b>shortlisted team</b> has their own login: the email they registered with and the password they chose.
            </>
          )}
          {step === "email" && (
            <>
              Enter the email address you registered with. We&apos;ll email you a 6-digit code, then you choose {forgot ? "a new" : "your own"} password.
            </>
          )}
          {step === "code" && (
            <>
              If <b style={{ overflowWrap: "anywhere" }}>{email}</b> belongs to a shortlisted team, a 6-digit code is on its way. It works for 10 minutes. Look in spam too.
            </>
          )}
          {step === "password" && <>Your email is verified. Choose a password with at least 8 characters that only you know. You&apos;ll log in with it from now on.</>}
        </p>

        {(step === "login" || step === "email") && (
          <label className="ops-field">
            <span>Email address</span>
            <input className="ops-input" type="email" inputMode="email" autoComplete="username" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
        )}
        {step === "code" && (
          <label className="ops-field">
            <span>6-digit code</span>
            <input className="ops-input ops-input--code" inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="[0-9]{6}" maxLength={6} title="6 digits" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
        )}
        {(step === "login" || step === "password") && (
          <label className="ops-field">
            <span>{step === "login" ? "Password" : "New password"}</span>
            <input className="ops-input" type={show ? "text" : "password"} autoComplete={step === "login" ? "current-password" : "new-password"} required minLength={step === "login" ? undefined : 8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        {step === "password" && (
          <>
            {/* Lets the browser save the new password under the right email. */}
            <input type="email" autoComplete="username" value={email} readOnly hidden />
            <label className="ops-field">
              <span>Type it again</span>
              <input className="ops-input" type={show ? "text" : "password"} autoComplete="new-password" required maxLength={128} value={repeat} onChange={(e) => setRepeat(e.target.value)} />
            </label>
          </>
        )}
        {(step === "login" || step === "password") && (
          <label className="ops-check">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
            <span>Show password</span>
          </label>
        )}

        {info && <div className="ops-alert ops-alert--ok" role="status">{info}</div>}
        {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
        <button className="ops-btn ops-btn--primary ops-btn--block" disabled={busy}>
          {busy ? "Please wait…" : { login: "Log in", email: "Email me a code", code: "Verify", password: "Save and open my dashboard" }[step]}
        </button>

        {step === "login" && (
          <div className="ops-actions" style={{ justifyContent: "space-between" }}>
            <button type="button" className="ops-link" onClick={() => askCode(false)}>First time here?</button>
            <button type="button" className="ops-link" onClick={() => askCode(true)}>Forgot password?</button>
          </div>
        )}
        {step === "code" && (
          <div className="ops-actions" style={{ justifyContent: "space-between" }}>
            <button type="button" className="ops-link" disabled={busy || wait > 0} onClick={resend}>
              {wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
            </button>
            <button type="button" className="ops-link" onClick={() => go("email")}>Use another email</button>
          </div>
        )}
        {step !== "login" && (
          <button type="button" className="ops-link" style={{ justifySelf: "start" }} onClick={() => go("login")}>← Back to log in</button>
        )}
        {step === "login" && (
          <p className="ops-small">
            Have the old shared password? It no longer opens the portal. Use &quot;First time here?&quot; once to verify your email. Not sure if you made it? <Link className="ops-link" href="/shortlisted">See shortlisted teams</Link>.
          </p>
        )}
      </form>
    </div>
  );
}
