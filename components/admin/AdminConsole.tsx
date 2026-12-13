"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, errorText, initSession } from "@/lib/api";
import Icon, { Brand } from "@/components/ops/Icon";
import type { Can, StaffUser } from "./shared";
import OverviewTab from "./OverviewTab";
import PaymentsTab from "./PaymentsTab";
import TeamsTab from "./TeamsTab";
import ReceiptsTab from "./ReceiptsTab";
import MedicalTab from "./MedicalTab";
import CheckinTab from "./CheckinTab";
import StaffTab from "./StaffTab";
import SettingsTab from "./SettingsTab";
import AuditTab from "./AuditTab";
import ResultReveal from "@/components/ResultReveal";

type TabId = "overview" | "preview" | "payments" | "teams" | "receipts" | "medical" | "checkin" | "staff" | "settings" | "audit";

/* perm: null = admins only. */
const TABS: { id: TabId; label: string; title: string; hint: string; icon: string; perm: string | null; group: string }[] = [
  { id: "overview", label: "Overview", title: "Overview", hint: "Live numbers for the final round", icon: "grid", perm: "overview", group: "Dashboard" },
  { id: "preview", label: "Result reveal preview", title: "Result reveal preview", hint: "Test the home-page reveal before results go live. Only the console can do this.", icon: "clock", perm: "overview", group: "Dashboard" },
  { id: "payments", label: "Verify payments", title: "Verify payments", hint: "Match transaction IDs with the college's records", icon: "check", perm: "payments", group: "Payments" },
  { id: "receipts", label: "College payment list", title: "College payment list", hint: "Upload the accounts office's payment report", icon: "file", perm: "receipts", group: "Payments" },
  { id: "teams", label: "Teams & members", title: "Teams & members", hint: "Shortlist, members, contacts and passes", icon: "users", perm: "teams_view", group: "Participants" },
  { id: "medical", label: "Medical & needs", title: "Medical & special needs", hint: "What participants asked you to know", icon: "heart", perm: "medical", group: "Participants" },
  { id: "checkin", label: "Gate check-in", title: "Gate check-in", hint: "Scan entry passes at the venue", icon: "scan", perm: "checkin", group: "Event day" },
  { id: "staff", label: "Coordinators", title: "Coordinators", hint: "Who can log in here and what they can do", icon: "shield", perm: null, group: "Admin" },
  { id: "settings", label: "Settings", title: "Settings", hint: "Publish results, payments, deadline, payment link", icon: "settings", perm: null, group: "Admin" },
  { id: "audit", label: "Activity log", title: "Activity log", hint: "Every login, decision and change", icon: "list", perm: "audit", group: "Admin" },
];

export default function AdminConsole() {
  const [me, setMe] = useState<StaffUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState<TabId | null>(null);

  const loadMe = useCallback(async () => {
    try {
      const r = await api<{ user: StaffUser }>("admin/me");
      setMe(r.user);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) console.error(e);
      setMe(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    initSession()
      .catch(() => undefined)
      .finally(loadMe);
  }, [loadMe]);

  const can: Can = useCallback(
    (perm) => !!me && (me.role === "admin" || (perm !== null && me.permissions.includes(perm))),
    [me],
  );
  const visible = useMemo(() => TABS.filter((t) => can(t.perm)), [can]);
  const active = visible.find((t) => t.id === tab) || visible[0];

  const logout = async () => {
    await api("admin/logout", { method: "POST" }).catch(() => undefined);
    setMe(null);
    setTab(null);
  };

  if (checking)
    return (
      <div className="ops-app">
        <div className="ops-spinner" aria-label="Loading" style={{ marginTop: "40vh" }} />
      </div>
    );
  if (!me) return <StaffLogin onDone={loadMe} />;

  const groups = [...new Set(visible.map((t) => t.group))];
  return (
    <div className="ops-app ops-app--admin">
      <aside className="ops-side">
        <Brand sub="Organiser console" />
        <nav className="ops-side-nav" aria-label="Console sections">
          {groups.map((g) => (
            <div key={g} style={{ display: "contents" }}>
              <p className="ops-side-label">{g}</p>
              {visible
                .filter((t) => t.group === g)
                .map((t) => (
                  <button
                    key={t.id}
                    className={`ops-side-item ${active?.id === t.id ? "is-active" : ""}`}
                    onClick={() => setTab(t.id)}
                    aria-current={active?.id === t.id ? "page" : undefined}
                  >
                    <Icon name={t.icon} /> {t.label}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <div className="ops-side-user">
          <b>{me.display_name}</b>
          <span className="ops-small">
            @{me.username} · {me.role === "admin" ? "Admin (full access)" : "Coordinator"}
          </span>
          <button className="ops-btn ops-btn--sm ops-btn--block" style={{ marginTop: 10 }} onClick={logout}>
            <Icon name="logout" /> Log out
          </button>
        </div>
      </aside>

      <div className="ops-main">
        <header className="ops-topbar">
          <div>
            <h1>{active?.title || "No access"}</h1>
            <p>{active?.hint || "Ask the admin to give your account a permission."}</p>
          </div>
          <div className="ops-actions">
            <span className={`ops-badge ${me.role === "admin" ? "ops-badge--lead" : "ops-badge--unpaid"}`}>{me.role === "admin" ? "Admin" : "Coordinator"}</span>
            <button className="ops-btn ops-btn--sm" onClick={logout} aria-label="Log out">
              <Icon name="logout" />
            </button>
          </div>
        </header>
        <div className="ops-content">
          {!active && <div className="ops-empty">Your account has no permissions yet. Ask the admin.</div>}
          {active?.id === "overview" && <OverviewTab go={(t) => setTab(t as TabId)} can={can} />}
          {active?.id === "preview" && (
            <>
              <div className="ops-alert ops-alert--warn" style={{ marginBottom: 16 }}>
                <b>Testing only.</b> This works now, before the results are published or announced, using the teams under Teams &amp; members. The public home page stays on its countdown until 5 Jan 2027, 5:00 PM.
              </div>
              <ResultReveal preview />
            </>
          )}
          {active?.id === "payments" && <PaymentsTab can={can} />}
          {active?.id === "receipts" && <ReceiptsTab />}
          {active?.id === "teams" && <TeamsTab can={can} />}
          {active?.id === "medical" && <MedicalTab />}
          {active?.id === "checkin" && <CheckinTab isAdmin={me.role === "admin"} />}
          {active?.id === "staff" && <StaffTab />}
          {active?.id === "settings" && <SettingsTab />}
          {active?.id === "audit" && <AuditTab />}
        </div>
      </div>
    </div>
  );
}

function StaffLogin({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"email" | "code" | "password">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (e?: FormEvent) => {
    e?.preventDefault();
    return run(async () => {
      const r = await api<{ message: string }>("admin/login/request-code", { body: { email } });
      setInfo(r.message);
      setCode("");
      setCooldown(60);
      setMode("code");
    });
  };

  const verifyCode = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await api("admin/login/verify-code", { body: { email, code } });
      onDone();
    });
  };

  const passwordLogin = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await api("admin/login", { body: { username, password } });
      setPassword("");
      onDone();
    });
  };

  const switchMode = (m: typeof mode) => {
    setError("");
    setMode(m);
  };

  return (
    <div className="ops-app">
      <header className="ops-portal-bar">
        <Brand sub="Organiser console" />
      </header>
      <main className="ops-portal ops-portal--center">
        <div className="ops-card ops-card--accent">
          <p className="ops-eyebrow">{mode === "password" ? "Coordinators" : "Admins only"}</p>
          <h1 className="ops-h1" style={{ fontSize: "2.4rem" }}>
            {mode === "code" ? "Enter your code" : mode === "password" ? "Coordinator login" : "Console login"}
          </h1>

          {mode === "email" && (
            <form className="ops-form" onSubmit={sendCode} style={{ marginTop: 14 }}>
              <p className="ops-muted">Enter your admin email and we&apos;ll send you a one-time 6-digit code. Only the registered admin addresses can log in. There is no password.</p>
              <label className="ops-field">
                <span>Admin email</span>
                <input className="ops-input" type="email" inputMode="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              </label>
              {error && <div className="ops-alert ops-alert--error">{error}</div>}
              <button className="ops-btn ops-btn--primary ops-btn--block" disabled={busy || !email}>
                {busy ? "Sending…" : "Send login code"}
              </button>
            </form>
          )}

          {mode === "code" && (
            <form className="ops-form" onSubmit={verifyCode} style={{ marginTop: 14 }}>
              {info && <div className="ops-alert">{info}</div>}
              <label className="ops-field">
                <span>6-digit code sent to {email}</span>
                <input
                  className="ops-input ops-input--code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </label>
              {error && <div className="ops-alert ops-alert--error">{error}</div>}
              <button className="ops-btn ops-btn--primary ops-btn--block" disabled={busy || code.length !== 6}>
                {busy ? "Checking…" : "Log in"}
              </button>
              <div className="ops-actions" style={{ justifyContent: "space-between" }}>
                <button type="button" className="ops-link" onClick={() => switchMode("email")}>
                  ← Different email
                </button>
                <button type="button" className="ops-link" onClick={() => sendCode()} disabled={cooldown > 0 || busy}>
                  {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
                </button>
              </div>
            </form>
          )}

          {mode === "password" && (
            <form className="ops-form" onSubmit={passwordLogin} style={{ marginTop: 14 }}>
              <label className="ops-field">
                <span>Username</span>
                <input className="ops-input" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} />
              </label>
              <label className="ops-field">
                <span>Password</span>
                <input className="ops-input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              {error && <div className="ops-alert ops-alert--error">{error}</div>}
              <button className="ops-btn ops-btn--primary ops-btn--block" disabled={busy}>
                {busy ? "Checking…" : "Log in"}
              </button>
              <p className="ops-small">For coordinator accounts created by an admin. Admins can&apos;t log in here: use the email code. Several failed attempts lock the account for 15 minutes.</p>
            </form>
          )}

          <p className="ops-small" style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
            {mode === "password" ? (
              <>
                <button type="button" className="ops-link" onClick={() => switchMode("email")}>
                  ← Admin login (email code)
                </button>
              </>
            ) : (
              <>
                Not an admin? Coordinators{" "}
                <button type="button" className="ops-link" onClick={() => switchMode("password")}>
                  log in here
                </button>
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
