"use client";

import dynamic from "next/dynamic";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError, errorText, initSession } from "@/lib/api";
import Icon, { Brand, MenuButton } from "@/components/ops/Icon";
import type { Can, StaffUser } from "./shared";

/* Each section's code is downloaded when it is opened, so the console itself starts fast. */
const loading = () => <div className="ops-spinner" aria-label="Loading" />;
const OverviewTab = dynamic(() => import("./OverviewTab"), { loading });
const PaymentsTab = dynamic(() => import("./PaymentsTab"), { loading });
const ShortlistTab = dynamic(() => import("./ShortlistTab"), { loading });
const TeamsTab = dynamic(() => import("./TeamsTab"), { loading });
const ChangesTab = dynamic(() => import("./ChangesTab"), { loading });
const ReceiptsTab = dynamic(() => import("./ReceiptsTab"), { loading });
const MedicalTab = dynamic(() => import("./MedicalTab"), { loading });
const CheckinTab = dynamic(() => import("./CheckinTab"), { loading });
const StaffTab = dynamic(() => import("./StaffTab"), { loading });
const SettingsTab = dynamic(() => import("./SettingsTab"), { loading });
const AuditTab = dynamic(() => import("./AuditTab"), { loading });
const StayTab = dynamic(() => import("./StayTab"), { loading });
const MealsTab = dynamic(() => import("./MealsTab"), { loading });
const FeedbackTab = dynamic(() => import("./FeedbackTab"), { loading });
const ResultUpload = dynamic(() => import("./ResultUpload"), { loading });
const ResultReveal = dynamic(() => import("@/components/ResultReveal"), { loading });

type TabId = "shortlist" | "overview" | "preview" | "payments" | "teams" | "changes" | "receipts" | "medical" | "stay" | "checkin" | "meals" | "feedback" | "staff" | "settings" | "audit";

/* perm: null = admins only. */
const TABS: { id: TabId; label: string; title: string; hint: string; icon: string; perm: string | null; group: string }[] = [
  { id: "overview", label: "Overview", title: "Overview", hint: "Live numbers for the final round", icon: "grid", perm: "overview", group: "Dashboard" },
  { id: "preview", label: "Result reveal preview", title: "Result reveal preview", hint: "See the home-page list before results go live. Only the console can do this.", icon: "clock", perm: "overview", group: "Dashboard" },
  { id: "payments", label: "Verify payments", title: "Verify payments", hint: "Match transaction IDs with the college's records", icon: "check", perm: "payments", group: "Payments" },
  { id: "receipts", label: "College payment list", title: "College payment list", hint: "Upload the accounts office's payment report", icon: "file", perm: "receipts", group: "Payments" },
  { id: "shortlist", label: "Shortlisted teams", title: "Shortlisted teams", hint: "Add team names, edit the shortlist and publish results", icon: "list", perm: null, group: "Participants" },
  { id: "teams", label: "Teams & members", title: "Teams & members", hint: "Shortlist, members, contacts and passes", icon: "users", perm: "teams_view", group: "Participants" },
  { id: "changes", label: "Member changes", title: "Member changes", hint: "Edits and removals team leads asked for. Nothing changes until you approve.", icon: "id", perm: null, group: "Participants" },
  { id: "medical", label: "Medical & needs", title: "Medical & special needs", hint: "What participants asked you to know", icon: "heart", perm: "medical", group: "Participants" },
  { id: "stay", label: "Accommodation", title: "Accommodation", hint: "Who is staying each night, and when they reach", icon: "home", perm: "stay", group: "Participants" },
  { id: "checkin", label: "Gate check-in", title: "Gate check-in", hint: "Scan entry passes at the venue", icon: "scan", perm: "checkin", group: "Event day" },
  { id: "meals", label: "Food & drinks", title: "Food & drinks", hint: "One plate per pass for every meal, unlimited tea & coffee", icon: "food", perm: "meals", group: "Event day" },
  { id: "feedback", label: "Feedback & certificates", title: "Feedback & certificates", hint: "Open these when the event ends", icon: "award", perm: "feedback", group: "Event day" },
  { id: "staff", label: "Coordinators", title: "Coordinators", hint: "Who can log in here and what they can do", icon: "shield", perm: null, group: "Admin" },
  { id: "settings", label: "Settings", title: "Settings", hint: "Payments, deadline, check-in, payment link", icon: "settings", perm: null, group: "Admin" },
  { id: "audit", label: "Activity log", title: "Activity log", hint: "Every login, decision and change", icon: "list", perm: "audit", group: "Admin" },
];

export default function AdminConsole() {
  const [me, setMe] = useState<StaffUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState<TabId | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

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
    initSession().catch(() => undefined);
    Promise.resolve().then(loadMe);
  }, [loadMe]);

  const can: Can = useCallback(
    (perm) => !!me && (me.role === "admin" || (perm !== null && me.permissions.includes(perm))),
    [me],
  );
  const visible = useMemo(() => TABS.filter((t) => can(t.perm)), [can]);
  const active = visible.find((t) => t.id === tab) || visible[0];

  const openTab = (id: TabId) => {
    setTab(id);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  const logout = async () => {
    await api("admin/logout", { method: "POST" }).catch(() => undefined);
    setMe(null);
    setTab(null);
    setMenuOpen(false);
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
      <aside className={`ops-side ${menuOpen ? "is-open" : ""}`} onKeyDown={(e) => e.key === "Escape" && setMenuOpen(false)}>
        <Brand sub="Organiser console" />
        <MenuButton open={menuOpen} onToggle={() => setMenuOpen((o) => !o)} />
        <nav className="ops-side-nav" id="ops-sections" aria-label="Console sections">
          {groups.map((g) => (
            <div key={g} style={{ display: "contents" }}>
              <p className="ops-side-label">{g}</p>
              {visible
                .filter((t) => t.group === g)
                .map((t) => (
                  <button
                    key={t.id}
                    className={`ops-side-item ${active?.id === t.id ? "is-active" : ""}`}
                    onClick={() => openTab(t.id)}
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
          {active?.id === "overview" && <OverviewTab go={(t) => openTab(t as TabId)} can={can} />}
          {active?.id === "preview" && (
            <>
              <ResultPreview editable={can("teams_edit")} />
              {can(null) && <button type="button" className="ops-btn" onClick={() => openTab("shortlist")}>Edit or delete a team</button>}
            </>
          )}
          {active?.id === "payments" && <PaymentsTab can={can} />}
          {active?.id === "receipts" && <ReceiptsTab />}
          {active?.id === "shortlist" && <ShortlistTab />}
          {active?.id === "teams" && <TeamsTab can={can} />}
          {active?.id === "changes" && <ChangesTab />}
          {active?.id === "medical" && <MedicalTab />}
          {active?.id === "checkin" && <CheckinTab isAdmin={me.role === "admin"} />}
          {active?.id === "stay" && <StayTab />}
          {active?.id === "meals" && <MealsTab />}
          {active?.id === "feedback" && <FeedbackTab isAdmin={me.role === "admin"} />}
          {active?.id === "staff" && <StaffTab />}
          {active?.id === "settings" && <SettingsTab />}
          {active?.id === "audit" && <AuditTab />}
        </div>
      </div>
    </div>
  );
}

function StaffLogin({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<"admin" | "coordinator">("admin");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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

  const adminLogin = (e: FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await api("admin/login/email", { body: { email, password } });
      setPassword("");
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
    setPassword("");
    setMode(m);
  };

  return (
    <div className="ops-app">
      <header className="ops-portal-bar">
        <Brand sub="Organiser console" />
      </header>
      <main className="ops-portal ops-portal--center">
        <div className="ops-card ops-card--accent">
          <p className="ops-eyebrow">{mode === "coordinator" ? "Coordinators" : "Admins only"}</p>
          <h1 className="ops-h1" style={{ fontSize: "2.4rem" }}>
            {mode === "coordinator" ? "Coordinator login" : "Console login"}
          </h1>

          {mode === "admin" && (
            <form className="ops-form" onSubmit={adminLogin} style={{ marginTop: 14 }}>
              <p className="ops-muted">Log in with your admin email and the admin password. Only the registered admin addresses can log in.</p>
              <label className="ops-field">
                <span>Admin email</span>
                <input className="ops-input" type="email" inputMode="email" autoComplete="username" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              </label>
              <label className="ops-field">
                <span>Admin password</span>
                <input className="ops-input" type="password" autoComplete="current-password" required maxLength={256} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              {error && <div className="ops-alert ops-alert--error">{error}</div>}
              <button className="ops-btn ops-btn--primary ops-btn--block" disabled={busy || !email || !password}>
                {busy ? "Checking…" : "Log in"}
              </button>
            </form>
          )}

          {mode === "coordinator" && (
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
              <p className="ops-small">For coordinator accounts created by an admin. Admins can&apos;t log in here: use the admin login. Several failed attempts lock the account for 15 minutes.</p>
            </form>
          )}

          <p className="ops-small" style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--line)" }}>
            {mode === "coordinator" ? (
              <>
                <button type="button" className="ops-link" onClick={() => switchMode("admin")}>
                  ← Admin login
                </button>
              </>
            ) : (
              <>
                Not an admin? Coordinators{" "}
                <button type="button" className="ops-link" onClick={() => switchMode("coordinator")}>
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

function ResultPreview({ editable }: { editable: boolean }) {
  const [revision, setRevision] = useState(0);
  return (
    <>
      {editable && <div className="ops-card" style={{ marginBottom: 16 }}>
        <ResultUpload onImported={() => setRevision((value) => value + 1)} />
      </div>}
      <ResultReveal key={revision} preview />
    </>
  );
}
