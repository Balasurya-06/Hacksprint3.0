"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText, formatDate, initSession } from "@/lib/api";
import { FEE_INCLUDES } from "@/lib/fee";
import { EVENT_HALL_RULE, STAY_NIGHT_INR, stayNights } from "@/lib/stay";
import StayPicker, { type StayRoom } from "@/components/ops/StayPicker";
import { OFFICIAL_CONTACTS, showPhone, whatsappLink } from "@/lib/contacts";
import dynamic from "next/dynamic";
import type { PassData } from "./EntryPass";
import Icon, { Brand, MenuButton } from "@/components/ops/Icon";

/* Downloaded only when opened, so the dashboard itself appears sooner. */
const loading = () => <div className="ops-spinner" aria-label="Loading" />;
const EntryPass = dynamic(() => import("./EntryPass"), { loading });
const AfterEventPanel = dynamic(() => import("./AfterEventPanel"), { loading });

type PayStatus = "unpaid" | "pending" | "verified" | "rejected";
/* The same fields as the college's Razorpay page. */
type Payer = { payer_name: string; college: string; department: string; team_name: string; email: string; phone: string; phone2: string };
type Submission = {
  id: number;
  transaction_id: string;
  amount_inr: number;
  stay_dates: string[];
  stay_room: StayRoom;
  payer: Partial<Payer>;
  paid_on: string | null;
  status: "pending" | "verified" | "rejected";
  reject_reason: string;
  created_at: string;
  reviewed_at: string | null;
};
type MemberRow = {
  id: number;
  name: string;
  is_leader: boolean;
  payment_status: PayStatus;
  can_be_changed: boolean;
  email?: string;
  phone?: string;
  college?: string;
};
type Dashboard = {
  me: MemberRow & {
    email: string;
    phone: string;
    college: string;
    submission: Submission | null;
    stay_payments: Submission[];
    pass_ready: boolean;
    medical_note: string;
    medical_updated_at: string | null;
  };
  team: { code: string; name: string; status: "shortlisted" | "waitlist" | "withdrawn"; track: string; size: number; max_size: number; paid: number; members: MemberRow[] };
  config: { payments_open: boolean; team_edits_open: boolean; fee_inr: number; payment_deadline: string | null; deadline_passed: boolean; announcement: string };
  payment_url: string | null;
};

const STATUS_LABEL: Record<PayStatus, string> = {
  unpaid: "Not paid",
  pending: "Verifying",
  verified: "Paid",
  rejected: "Rejected",
};

function Badge({ status }: { status: PayStatus }) {
  return <span className={`ops-badge ops-badge--${status}`}>{STATUS_LABEL[status]}</span>;
}

type TabId = "overview" | "payment" | "team" | "stay" | "checklist" | "medical" | "certificate" | "help";

export default function ParticipantPortal() {
  const [stage, setStage] = useState<"loading" | "login" | "dash">("loading");
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    try {
      const d = await api<Dashboard>("me");
      setDash(d);
      setStage("dash");
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setDash(null);
        setStage("login");
        return false;
      }
      setError(errorText(e));
      setStage((s) => (s === "loading" ? "login" : s));
      return false;
    }
  }, []);

  useEffect(() => {
    // Side by side: the dashboard doesn't need the session call to finish first.
    initSession().catch(() => undefined);
    Promise.resolve().then(loadDashboard);
  }, [loadDashboard]);

  // Pick up a verification that happened while the tab was in the background.
  useEffect(() => {
    if (stage !== "dash") return;
    const onFocus = () => {
      if (document.visibilityState === "visible") loadDashboard();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [stage, loadDashboard]);

  const logout = async () => {
    await api("auth/logout", { method: "POST" }).catch(() => undefined);
    setDash(null);
    setStage("login");
  };

  if (stage === "loading")
    return (
      <div className="ops-app">
        <div className="ops-spinner" aria-label="Loading" style={{ marginTop: "40vh" }} />
      </div>
    );

  if (stage === "dash" && dash) return <PortalShell dash={dash} setDash={setDash} reload={loadDashboard} logout={logout} />;

  return (
    <div className="ops-app">
      <header className="ops-portal-bar">
        <Brand sub="Participant dashboard" />
        <Link href="/#results" className="ops-btn ops-btn--sm">
          See results
        </Link>
      </header>
      <main className="ops-portal ops-portal--center">
        <LoginCard onLoggedIn={loadDashboard} initialError={error} />
      </main>
    </div>
  );
}

/* ── App shell: sidebar + top bar, same layout as the organiser console ── */
function PortalShell({ dash, setDash, reload, logout }: { dash: Dashboard; setDash: (d: Dashboard) => void; reload: () => Promise<boolean>; logout: () => void }) {
  const [tab, setTab] = useState<TabId>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const openTab = (id: TabId) => {
    setTab(id);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };
  const [refreshing, setRefreshing] = useState(false);
  const { me, team } = dash;
  const status = me.payment_status;
  const verified = status === "verified";
  const needsAction = status === "unpaid" || status === "rejected";

  const tabs: { id: TabId; label: string; title: string; hint: string; icon: string; group: string; flag?: string }[] = [
    { id: "overview", label: "Overview", title: "Overview", hint: "Your final-round status at a glance", icon: "grid", group: "Dashboard" },
    {
      id: "payment",
      label: verified ? "Entry pass" : "Pay entry fee",
      title: verified ? "Your entry pass" : "Pay your entry fee",
      hint: verified ? "Show this QR at the gate with your college ID" : "Pay on the college's Razorpay link, then submit your payment ID",
      icon: verified ? "ticket" : "rupee",
      group: "Final round",
      flag: needsAction ? "!" : undefined,
    },
    { id: "team", label: "My team", title: "Your team", hint: `${team.code} · ${team.paid} of ${team.size} members paid`, icon: "users", group: "Final round" },
    { id: "stay", label: "Accommodation", title: "Accommodation", hint: "Optional: nights of 4 and 6 February", icon: "home", group: "Event day" },
    { id: "checklist", label: "Before you come", title: "Before you come", hint: "What to bring to the final round at KAHE", icon: "list", group: "Event day" },
    { id: "medical", label: "Medical & needs", title: "Medical & special needs", hint: "Private: only the organisers' medical desk sees this", icon: "heart", group: "Event day" },
    { id: "certificate", label: "Certificate", title: "Feedback & certificate", hint: "Opens when the event ends", icon: "award", group: "After the event" },
    { id: "help", label: "Help & contact", title: "Help & contact", hint: "Reach the organisers", icon: "phone", group: "Support" },
  ];
  const active = tabs.find((t) => t.id === tab) || tabs[0];
  const groups = [...new Set(tabs.map((t) => t.group))];

  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  return (
    <div className="ops-app ops-app--admin">
      <aside className={`ops-side ${menuOpen ? "is-open" : ""}`} onKeyDown={(e) => e.key === "Escape" && setMenuOpen(false)}>
        <Brand sub="Participant dashboard" />
        <MenuButton open={menuOpen} onToggle={() => setMenuOpen((o) => !o)} flag={needsAction} />
        <nav className="ops-side-nav" id="ops-sections" aria-label="Dashboard sections">
          {groups.map((g) => (
            <div key={g} style={{ display: "contents" }}>
              <p className="ops-side-label">{g}</p>
              {tabs
                .filter((t) => t.group === g)
                .map((t) => (
                  <button key={t.id} className={`ops-side-item ${active.id === t.id ? "is-active" : ""}`} onClick={() => openTab(t.id)} aria-current={active.id === t.id ? "page" : undefined}>
                    <Icon name={t.icon} /> {t.label}
                    {t.flag && <em aria-label="Action needed">{t.flag}</em>}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <div className="ops-side-user">
          <b>{me.name}</b>
          <span className="ops-small">
            {team.code} · {me.is_leader ? "Team lead" : "Team member"}
          </span>
          <button className="ops-btn ops-btn--sm ops-btn--block" style={{ marginTop: 10 }} onClick={logout}>
            <Icon name="logout" /> Log out
          </button>
        </div>
      </aside>

      <div className="ops-main">
        <header className="ops-topbar">
          <div>
            <h1>{active.title}</h1>
            <p>{active.hint}</p>
          </div>
          <div className="ops-actions">
            <Badge status={status} />
            <button className="ops-btn ops-btn--sm" onClick={refresh} disabled={refreshing} aria-label="Refresh status">
              {refreshing ? "…" : "↻"}
            </button>
            <button className="ops-btn ops-btn--sm" onClick={logout} aria-label="Log out">
              <Icon name="logout" />
            </button>
          </div>
        </header>
        <div className="ops-content">
          {active.id === "overview" && <OverviewView dash={dash} go={openTab} />}
          {active.id === "payment" && <PaymentView dash={dash} setDash={setDash} />}
          {active.id === "team" && (
            <div style={{ maxWidth: 860 }}>
              <TeamPanel dash={dash} setDash={setDash} />
            </div>
          )}
          {active.id === "checklist" && (
            <div style={{ maxWidth: 860 }}>
              <ChecklistCard />
            </div>
          )}
          {active.id === "stay" && (
            <div style={{ maxWidth: 860 }}>
              <AccommodationCard dash={dash} />
              <StayPaymentCard dash={dash} setDash={setDash} onPayEntry={() => openTab("payment")} />
              <SafePaymentCard />
            </div>
          )}
          {active.id === "medical" && (
            <div style={{ maxWidth: 860 }}>
              <MedicalCard dash={dash} setDash={setDash} />
            </div>
          )}
          {active.id === "certificate" && (
            <div style={{ maxWidth: 860 }}>
              <AfterEventPanel />
            </div>
          )}
          {active.id === "help" && <HelpCard teamCode={team.code} />}
        </div>
      </div>
    </div>
  );
}

/* ── Login (registered email + common participant password) ─────────── */
function LoginCard({ onLoggedIn, initialError }: { onLoggedIn: () => Promise<boolean>; initialError: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);

  const login = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("auth/login", { body: { email, password } });
      if (!(await onLoggedIn())) {
        setError("We couldn't open your dashboard. Please try again.");
        setBusy(false);
      }
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="ops-card ops-card--accent">
      <p className="ops-eyebrow">Final round · Participant portal</p>
      <h1 className="ops-h1" style={{ fontSize: "clamp(2rem, 6vw, 2.8rem)" }}>
        Log in
      </h1>
      <form className="ops-form" onSubmit={login} style={{ marginTop: 14 }}>
        <p className="ops-muted">
          Only members of <b>shortlisted teams</b> can log in. Use the email address you registered with and the participant password shared by the organisers.
        </p>
        <label className="ops-field">
          <span>Email address</span>
          <input className="ops-input" type="email" inputMode="email" autoComplete="username" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </label>
        <label className="ops-field">
          <span>Participant password</span>
          <input className="ops-input" type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <button className="ops-btn ops-btn--primary ops-btn--block" disabled={busy || !email || !password}>
          {busy ? "Logging in…" : "Log in"}
        </button>
        <p className="ops-small">
          Not sure if you made it? <Link className="ops-link" href="/#results">See the results</Link> on the home page.
        </p>
      </form>
    </div>
  );
}

/* ── Dashboard ──────────────────────────────────────────────────────── */
function useCountdown(iso: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [iso]);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "Closed";
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m left`;
}

const STATUS_TEXT: Record<PayStatus, string> = {
  unpaid: "Pay your entry fee to confirm your seat.",
  pending: "Payment submitted. We're verifying it with the college's records.",
  verified: "You're confirmed. Your entry pass is ready.",
  rejected: "We couldn't verify your payment. Please check and resubmit.",
};

function progressSteps(dash: Dashboard) {
  const { me, config } = dash;
  const status = me.payment_status;
  return [
    { label: "Logged in", done: true },
    { label: `Pay ₹${config.fee_inr} (plus accommodation, only if you need it) on the college's official Razorpay link`, done: status === "pending" || status === "verified" },
    { label: "Submit the same details and your payment ID here", done: status === "pending" || status === "verified" },
    { label: "Organisers match it with the college's payment records", done: status === "verified" },
    { label: "Download your personal entry pass", done: me.pass_ready },
  ];
}

function ProgressCard({ dash }: { dash: Dashboard }) {
  const steps = progressSteps(dash);
  const current = steps.findIndex((s) => !s.done);
  const { config } = dash;
  return (
    <div className="ops-card">
      <h2 className="ops-h2" style={{ marginBottom: 12 }}>
        Your progress
      </h2>
      <ol className="ops-steps">
        {steps.map((s, i) => (
          <li key={s.label} className={s.done ? "is-done" : i === current ? "is-current" : ""}>
            {s.label}
          </li>
        ))}
      </ol>
      {config.payment_deadline && (
        <p className="ops-small" style={{ marginTop: 12 }}>
          Deadline: <b className="ops-mono">{formatDate(config.payment_deadline)}</b>. Unpaid seats may be given to waitlisted teams.
        </p>
      )}
    </div>
  );
}

function RuleNotice() {
  return (
    <div className="ops-alert ops-alert--rule" style={{ marginBottom: 18 }}>
      <Icon name="alert" />
      <span>
        <b>Do not change your team members without the organisers&apos; permission.</b> The team that was shortlisted is the team that competes. If someone can&apos;t attend, call or email the organisers <i>before</i> making any change.
      </span>
    </div>
  );
}

function OverviewView({ dash, go }: { dash: Dashboard; go: (t: TabId) => void }) {
  const { me, team, config } = dash;
  const status = me.payment_status;
  const countdown = useCountdown(config.payment_deadline);
  const verified = status === "verified";

  return (
    <>
      <section className="ops-hero">
        <div className="ops-hero-card">
          <p className="ops-eyebrow">
            {team.code} · {team.name}
          </p>
          <h1>Hi, {me.name.split(" ")[0]}</h1>
          <p className="ops-muted" style={{ marginBottom: 12 }}>
            {me.is_leader ? "Team lead" : "Team member"} · {me.email}
            {team.track ? ` · ${team.track}` : ""}
          </p>
          <div className="ops-actions">
            <Badge status={status} />
            <span className="ops-small">{STATUS_TEXT[status]}</span>
          </div>
          <div className="ops-actions" style={{ marginTop: 16 }}>
            <button className={`ops-btn ${verified ? "ops-btn--good" : "ops-btn--primary"}`} onClick={() => go("payment")}>
              <Icon name={verified ? "ticket" : "rupee"} /> {verified ? "Open my entry pass" : status === "pending" ? "View my payment" : `Pay ₹${config.fee_inr}`}
            </button>
            <button className="ops-btn" onClick={() => go("team")}>
              <Icon name="users" /> My team
            </button>
            <button className="ops-btn" onClick={() => go("stay")}>
              <Icon name="home" /> Accommodation
            </button>
          </div>
        </div>
        <div className="ops-kpis">
          <div className={`ops-stat ${verified ? "ops-stat--good" : status === "rejected" ? "ops-stat--bad" : "ops-stat--warn"}`}>
            <b>{STATUS_LABEL[status]}</b>
            <span>My payment</span>
          </div>
          <div className={`ops-stat ${team.paid === team.size && team.size > 0 ? "ops-stat--good" : ""}`}>
            <b>
              {team.paid}/{team.size}
            </b>
            <span>Team members paid</span>
          </div>
          <div className="ops-stat">
            <b>₹{config.fee_inr}</b>
            <span>Fee per member</span>
          </div>
          <div className={`ops-stat ${countdown === "Closed" ? "ops-stat--bad" : ""}`}>
            <b style={{ fontSize: countdown && countdown.length > 8 ? "1.35rem" : undefined }}>{countdown || "TBA"}</b>
            <span>Payment deadline</span>
          </div>
        </div>
      </section>

      {config.announcement && (
        <div className="ops-alert ops-alert--warn" style={{ marginBottom: 14, whiteSpace: "pre-line" }}>
          <b>Announcement:</b> {config.announcement}
        </div>
      )}
      <RuleNotice />
      <AccommodationCard dash={dash} onOpen={() => go("stay")} />

      <div className="ops-dash">
        <div>
          <ProgressCard dash={dash} />
        </div>
        <div>
          <div className="ops-card">
            <div className="ops-card-head">
              <div>
                <h2 className="ops-h2">Team status</h2>
                <p className="ops-small">
                  {team.paid} of {team.size} members paid
                </p>
              </div>
              <button className="ops-btn ops-btn--sm" onClick={() => go("team")}>
                Details →
              </button>
            </div>
            <div className="ops-progress" style={{ marginBottom: 14 }}>
              <i style={{ width: `${team.size ? (team.paid / team.size) * 100 : 0}%` }} />
            </div>
            <div className="ops-members">
              {team.members.map((m) => (
                <div key={m.id} className={`ops-member ${m.id === me.id ? "is-me" : ""}`}>
                  <span className="ops-member-name">
                    {m.name} {m.id === me.id && <span className="ops-small">(you)</span>}
                  </span>
                  <div className="ops-actions">
                    {m.is_leader && <span className="ops-badge ops-badge--lead">Lead</span>}
                    <Badge status={m.payment_status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="ops-card">
            <h2 className="ops-h2" style={{ marginBottom: 10 }}>
              Quick links
            </h2>
            <div className="ops-actions">
              <button className="ops-btn ops-btn--sm" onClick={() => go("checklist")}>
                <Icon name="list" /> Before you come
              </button>
              <button className="ops-btn ops-btn--sm" onClick={() => go("medical")}>
                <Icon name="heart" /> Medical needs
              </button>
              <button className="ops-btn ops-btn--sm" onClick={() => go("help")}>
                <Icon name="phone" /> Help
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function PaymentView({ dash, setDash }: { dash: Dashboard; setDash: (d: Dashboard) => void }) {
  const status = dash.me.payment_status;
  return (
    <>
      {dash.config.announcement && (
        <div className="ops-alert ops-alert--warn" style={{ marginBottom: 14, whiteSpace: "pre-line" }}>
          <b>Announcement:</b> {dash.config.announcement}
        </div>
      )}
      <div className="ops-dash">
        <div>
          <div className="ops-card ops-card--accent">
            <div className="ops-card-head">
              <h2 className="ops-h2">{status === "verified" ? "Your entry pass" : "Pay your entry fee"}</h2>
              <Badge status={status} />
            </div>
            {status === "verified" ? <PassPanel /> : <PaymentPanel dash={dash} setDash={setDash} purpose="entry" />}
          </div>
        </div>
        <div>
          <SafePaymentCard />
          <ProgressCard dash={dash} />
        </div>
      </div>
    </>
  );
}

/* Call + WhatsApp for every official number. */
function OfficialNumbers({ message }: { message: string }) {
  return (
    <ul className="ops-contacts">
      {OFFICIAL_CONTACTS.map((n) => (
        <li key={n}>
          <b className="ops-mono">{showPhone(n)}</b>
          <span className="ops-actions">
            <a className="ops-btn ops-btn--sm" href={`tel:+91${n}`}>
              <Icon name="phone" /> Call
            </a>
            <a className="ops-btn ops-btn--sm ops-btn--good" href={whatsappLink(n, message)} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          </span>
        </li>
      ))}
    </ul>
  );
}

function AccommodationCard({ dash, onOpen }: { dash: Dashboard; onOpen?: () => void }) {
  const { me, team } = dash;
  return (
    <div className="ops-card ops-card--stay" style={{ marginBottom: 18 }}>
      <h2 className="ops-h2">
        <Icon name="home" /> Need accommodation?
      </h2>
      <p style={{ margin: "8px 0 0" }}>
        <b>Accommodation is optional.</b> If you don&apos;t need it, pay only the ₹{dash.config.fee_inr} entry fee. It is available only on the <b>nights of 4 and 6 February</b>: <b>₹{STAY_NIGHT_INR}</b> per person for one night, <b>₹{STAY_NIGHT_INR * 2}</b> for both.
      </p>
      <ol className="ops-steps" style={{ margin: "14px 0" }}>
        <li><b>Night of 4 February:</b> come the day before and stay until the event starts.</li>
        <li><b>5 February, 8 AM to 6 February, 8 PM:</b> the event. No accommodation.</li>
        <li><b>Night of 6 February:</b> stay after the event and leave on the morning of 7 February.</li>
      </ol>
      <p className="ops-alert ops-alert--warn" style={{ margin: "0 0 14px" }}>{EVENT_HALL_RULE}</p>
      <p style={{ margin: "0 0 14px" }}>
        There is no separate request form. Each person pays for their own nights on the same official link as the entry fee, and chooses those nights when submitting the payment ID here.
      </p>
      {onOpen && (
        <button className="ops-btn ops-btn--primary" style={{ marginBottom: 12 }} onClick={onOpen}>
          <Icon name="home" /> Choose accommodation
        </button>
      )}
      <OfficialNumbers message={`Hi, I have a question about accommodation for the HackSprint 3.0 final round. Name: ${me.name}. Team: ${team.code} ${team.name}.`} />
    </div>
  );
}

function SafePaymentCard() {
  return (
    <div className="ops-card ops-card--safe">
      <h2 className="ops-h2" style={{ marginBottom: 10 }}>
        <Icon name="shield" /> Beware of payment scams
      </h2>
      <ul className="ops-rules">
        <li>
          <Icon name="check" />
          <span>
            <b>There is only one payment link:</b> our college&apos;s official Razorpay link, shown on the payment page of this dashboard.
          </span>
        </li>
        <li>
          <Icon name="alert" />
          <span>
            <b>Don&apos;t pay through any other link,</b> QR code, UPI ID or number, even if it comes from a WhatsApp group or someone who says they are an organiser.
          </span>
        </li>
        <li>
          <Icon name="home" />
          <span>
            <b>Accommodation is paid on the same link.</b> If anyone sends you a different link for it, don&apos;t pay.
          </span>
        </li>
      </ul>
      <p style={{ margin: "16px 0 8px" }}>
        <b>Official event coordinator numbers.</b> Don&apos;t trust any other number. If someone else asks you for money or sends a payment link, tell us right away:
      </p>
      <OfficialNumbers message="Hi, I want to report a suspicious payment message about HackSprint 3.0." />
      <p className="ops-alert ops-alert--error" style={{ margin: "14px 0 0" }}>
        The organisers are not responsible for money paid through any other link or to any other number, or for any loss from such scams.
      </p>
    </div>
  );
}

function HelpCard({ teamCode }: { teamCode: string }) {
  return (
    <div className="ops-grid ops-grid--2" style={{ maxWidth: 960 }}>
      <div className="ops-card ops-card--accent">
        <h2 className="ops-h2" style={{ marginBottom: 8 }}>
          Talk to the organisers
        </h2>
        <p className="ops-muted">
          Always mention your team code <b className="ops-mono">{teamCode}</b> so we can find you quickly.
        </p>
        <div style={{ margin: "14px 0" }}>
          <OfficialNumbers message={`Hi, I have a question about HackSprint 3.0. Team: ${teamCode}.`} />
        </div>
        <a className="ops-btn" href="mailto:hacksprint.official@gmail.com">
          Email us
        </a>
      </div>
      <SafePaymentCard />
      <div className="ops-card">
        <h2 className="ops-h2" style={{ marginBottom: 10 }}>
          Common questions
        </h2>
        <ul className="ops-rules">
          <li>
            <Icon name="rupee" />
            <span>
              <b>Paid but entered the wrong ID?</b> Email us a screenshot of your receipt with your team code.
            </span>
          </li>
          <li>
            <Icon name="clock" />
            <span>
              <b>How long does verification take?</b> Usually less than a day. You&apos;ll get an email when your pass is ready.
            </span>
          </li>
          <li>
            <Icon name="users" />
            <span>
              <b>A teammate can&apos;t come?</b> Contact us before changing anyone. Changes need the organisers&apos; permission.
            </span>
          </li>
        </ul>
      </div>
    </div>
  );
}

function ChecklistCard() {
  return (
    <div className="ops-card">
      <h2 className="ops-h2" style={{ marginBottom: 4 }}>
        Before you come
      </h2>
      <p className="ops-small" style={{ marginBottom: 12 }}>
        Final round, KAHE Coimbatore · on-site verification at the gate
      </p>
      <ul className="ops-rules">
        <li>
          <Icon name="id" />
          <span>
            <b>Bring your college ID card and your Aadhaar card.</b> Both are checked with your entry pass at on-site verification. No entry without them.
          </span>
        </li>
        <li>
          <Icon name="ticket" />
          <span>
            <b>Your personal entry pass</b> on your phone or printed. Each pass works once and only for you.
          </span>
        </li>
        <li>
          <Icon name="laptop" />
          <span>
            <b>Bring all the equipment your project needs:</b> laptop, charger, extension cord, mouse, hardware kits, sensors, cables and anything else you&apos;ll build with. We can&apos;t provide personal equipment.
          </span>
        </li>
        <li>
          <Icon name="pill" />
          <span>
            <b>Medical needs:</b> if you take regular medicines (tablets, inhaler, etc.), bring enough for the whole event. If you have a condition or need anything, tell us beforehand using the form below so we can be ready.
          </span>
        </li>
      </ul>
    </div>
  );
}

function MedicalCard({ dash, setDash }: { dash: Dashboard; setDash: (d: Dashboard) => void }) {
  const saved = dash.me.medical_note;
  const [note, setNote] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const d = await api<Dashboard>("me/medical", { body: { note } });
      setDash(d);
      setMsg(note.trim() ? "Saved. The organisers' medical desk can see it." : "Removed.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ops-card ops-form" onSubmit={save}>
      <div>
        <h2 className="ops-h2" style={{ marginBottom: 4 }}>
          <Icon name="heart" /> Medical / special needs
        </h2>
        <p className="ops-small">
          Optional and private. Only the organisers&apos; medical desk sees this. E.g. &quot;Asthma, carry an inhaler&quot;, &quot;Diabetic&quot;, &quot;Food allergy: peanuts&quot;, &quot;Need wheelchair access&quot;.
        </p>
      </div>
      <textarea className="ops-textarea" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nothing to share? Leave this empty." />
      {msg && <div className="ops-alert ops-alert--ok">{msg}</div>}
      {error && <div className="ops-alert ops-alert--error">{error}</div>}
      <div className="ops-actions" style={{ justifyContent: "space-between" }}>
        <span className="ops-small">{dash.me.medical_updated_at ? `Last updated ${formatDate(dash.me.medical_updated_at)}` : ""}</span>
        <button className="ops-btn ops-btn--sm ops-btn--primary" disabled={busy || note.trim() === saved.trim()}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

/* Accommodation tab: what's already paid, and paying for a night after the entry fee. */
function StayPaymentCard({ dash, setDash, onPayEntry }: { dash: Dashboard; setDash: (d: Dashboard) => void; onPayEntry: () => void }) {
  const { me } = dash;
  const entryPaid = me.payment_status === "pending" || me.payment_status === "verified";
  const claims = [...(me.submission?.stay_dates.length ? [me.submission] : []), ...me.stay_payments];
  const taken = claims.filter((s) => s.status !== "rejected").flatMap((s) => s.stay_dates);
  return (
    <div className="ops-card" style={{ marginBottom: 18 }}>
      <h2 className="ops-h2" style={{ marginBottom: 12 }}>
        <Icon name="rupee" /> My accommodation payment
      </h2>
      {claims.map((s) => (
        <div key={s.id} style={{ marginBottom: 12 }}>
          <b>Night of {stayNights(s.stay_dates)}</b> · {s.stay_room === "women" ? "Women" : "Men"} <Badge status={s.status} />
          <div className="ops-small ops-mono">{s.transaction_id}</div>
          {s.status === "rejected" && s.reject_reason && <div className="ops-small">“{s.reject_reason}”</div>}
        </div>
      ))}
      {!entryPaid ? (
        <>
          <p style={{ margin: "0 0 12px" }}>You haven&apos;t paid the entry fee yet. Choose your nights there and pay for everything together.</p>
          <button className="ops-btn ops-btn--primary" onClick={onPayEntry}>Pay entry fee and accommodation</button>
        </>
      ) : taken.length >= 2 ? (
        <p style={{ margin: 0 }}>Both nights are submitted. There&apos;s nothing more to pay.</p>
      ) : (
        /* A new form after each submission, so an old payment ID is never left in it. */
        <PaymentPanel key={claims.length} dash={dash} setDash={setDash} purpose="stay" taken={taken} />
      )}
    </div>
  );
}

function PaymentPanel({ dash, setDash, purpose, taken = [] }: { dash: Dashboard; setDash: (d: Dashboard) => void; purpose: "entry" | "stay"; taken?: string[] }) {
  const { me, team, config, payment_url } = dash;
  const entry = purpose === "entry";
  const [nights, setNights] = useState<string[]>([]);
  const [room, setRoom] = useState<StayRoom>("");
  const total = (entry ? config.fee_inr : 0) + STAY_NIGHT_INR * nights.length;
  const ready = nights.length ? room !== "" : entry;
  const sub = me.submission;
  const [txn, setTxn] = useState("");
  // Filled in from what we already know; they only correct it to match what they typed on the college page.
  const [payer, setPayer] = useState<Payer>({ payer_name: me.name, college: me.college || "", department: "", team_name: team.name, email: me.email, phone: me.phone || "", phone2: "", ...sub?.payer });
  const field = (key: keyof Payer, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="ops-field">
      <span>{label}</span>
      <input className="ops-input" required minLength={2} maxLength={80} value={payer[key]} onChange={(e) => setPayer({ ...payer, [key]: e.target.value })} {...props} />
    </label>
  );
  const [paidOn, setPaidOn] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const today = new Date().toISOString().slice(0, 10);

  if (entry && me.payment_status === "pending" && sub) {
    return (
      <div className="ops-form">
        <div className="ops-alert">We&apos;ve got your payment ID. The organisers are matching it with the college&apos;s payment records. You&apos;ll get an email as soon as your pass is ready. This usually takes less than a day.</div>
        <dl className="ops-kv">
          <dt>Transaction</dt>
          <dd className="ops-mono">{sub.transaction_id}</dd>
          <dt>Amount</dt>
          <dd>₹{sub.amount_inr}</dd>
          <dt>Accommodation</dt>
          <dd>{sub.stay_dates.length ? `Night of ${stayNights(sub.stay_dates)}` : "Not needed"}</dd>
          <dt>Submitted</dt>
          <dd>{formatDate(sub.created_at)}</dd>
        </dl>
        <p className="ops-small">Entered the wrong ID? Email us with a screenshot of your receipt and your team code.</p>
      </div>
    );
  }

  if (!config.payments_open) {
    return (
      <div className="ops-alert ops-alert--warn">
        {config.deadline_passed ? "The payment deadline has passed. Contact the organisers if you already paid." : "Payments aren't open yet. We'll email you when they are."}
      </div>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d = await api<Dashboard>("me/payment", { body: { transaction_id: txn.trim(), ...payer, paid_on: paidOn || null, purpose, stay_dates: nights, stay_room: room } });
      setDash(d);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ops-form">
      {entry && me.payment_status === "rejected" && sub && (
        <div className="ops-alert ops-alert--error">
          We couldn&apos;t verify <b className="ops-mono">{sub.transaction_id}</b>: {sub.reject_reason}. Please check your receipt and submit the correct ID below.
        </div>
      )}

      {entry && (
        <>
          <p style={{ margin: 0 }}>
            Each member pays <b>₹{config.fee_inr}</b> on our college&apos;s official Razorpay page. Payment doesn&apos;t happen inside this dashboard.
          </p>
          <div className="ops-alert ops-alert--ok">
            <b>What the ₹{config.fee_inr} entry fee covers for each person:</b> {FEE_INCLUDES}. Show your entry pass at the food counter.
          </div>
        </>
      )}
      <div>
        <h3 className="ops-h2" style={{ fontSize: "1.15rem" }}>{entry ? "Need accommodation? (optional)" : "Add accommodation (optional)"}</h3>
        <p className="ops-small" style={{ margin: "4px 0 10px" }}>
          {entry ? "If you don't need it, leave this empty and pay only the entry fee. " : ""}There is no accommodation on the night of 5 February: everyone is in the event hall.
        </p>
        <StayPicker dates={nights} room={room} taken={taken} onChange={(d, r) => { setNights(d); setRoom(r); setConfirm(false); }} />
      </div>
      {total > 0 && (
        <div className="ops-alert">
          <b>Your total: ₹{total}</b>
          <br />
          On the college page, tick only: {entry && <b>Registration fees ₹{config.fee_inr}</b>}
          {entry && nights.length > 0 && " and "}
          {nights.length > 0 && <b>Accommodation {nights.length} day ₹{STAY_NIGHT_INR * nights.length}</b>}.
        </div>
      )}
      <ol className="ops-steps">
        <li>Open the official link below.</li>
        <li>Fill in your details on the college page, check the total and pay.</li>
        <li>Come back here and fill in the same details with your payment ID.</li>
      </ol>

      {payment_url && (
        <a
          className="ops-btn ops-btn--primary ops-btn--block"
          href={payment_url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            setOpened(true);
            setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 400);
          }}
        >
          Open the official payment link ↗
        </a>
      )}
      {payment_url && (
        <p className="ops-small">
          The only official link: <b className="ops-mono" style={{ overflowWrap: "anywhere" }}>{payment_url}</b>. Pay for yourself only, and keep a screenshot of the success screen.
        </p>
      )}

      <form ref={formRef} className="ops-form" onSubmit={submit} style={{ marginTop: 8, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
        <h3 className="ops-h2" style={{ fontSize: "1.15rem" }}>
          {opened ? "Done paying? " : "Already paid? "}Submit your details
        </h3>
        <label className="ops-field">
          <span>Payment ID (from your receipt)</span>
          <input className="ops-input ops-mono" required maxLength={60} value={txn} onChange={(e) => setTxn(e.target.value)} placeholder="pay_XXXXXXXXXXXXXX" autoComplete="off" spellCheck={false} />
        </label>
        <p className="ops-small" style={{ marginTop: -6 }}>
          Find it on the payment success screen or in the receipt email/SMS from Razorpay. It usually starts with <code className="ops-mono">pay_</code>. Don&apos;t enter your bank&apos;s UPI reference number unless the receipt has no other ID.
        </p>
        <p className="ops-small">Fill these in exactly as you did on the college page.</p>
        <div className="ops-row">
          {field("payer_name", "Payer name", { autoComplete: "name" })}
          {field("college", "College name", { maxLength: 120 })}
        </div>
        <div className="ops-row">
          {field("department", "Department")}
          {field("team_name", "Team name")}
        </div>
        {field("email", "Email", { type: "email", maxLength: 254 })}
        <div className="ops-row">
          {field("phone", "Mobile phone", { type: "tel", inputMode: "tel", minLength: 10, maxLength: 15 })}
          {field("phone2", "Mobile number 2 (optional)", { type: "tel", inputMode: "tel", required: false, minLength: 10, maxLength: 15 })}
        </div>
        <label className="ops-field">
          <span>Payment date (optional)</span>
          <input className="ops-input" type="date" min="2026-01-01" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </label>
        <div className="ops-alert">
          <b>Accommodation:</b> {nights.length ? `night of ${stayNights(nights)}` : entry ? "not needed" : "choose a night above"}. <b>Amount paid: ₹{total}</b>
          <br />
          Choose only the nights you paid for (change them above). If you choose 2 nights but paid for 1, only 1 night will be approved.
        </div>
        <label className="ops-check">
          <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />I paid ₹{total} for myself ({me.name}) and this ID is from my own receipt.
        </label>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <button className="ops-btn ops-btn--good ops-btn--block" disabled={busy || !confirm || !ready || txn.trim().length < 6}>
          {busy ? "Submitting…" : "Submit for verification"}
        </button>
      </form>
    </div>
  );
}

function PassPanel() {
  const [pass, setPass] = useState<PassData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<PassData>("me/pass").then(setPass).catch((e) => setError(errorText(e)));
  }, []);
  if (error) return <div className="ops-alert ops-alert--error">{error}</div>;
  if (!pass) return <div className="ops-spinner" aria-label="Loading pass" />;
  return (
    <>
      <div className="ops-alert ops-alert--ok" style={{ marginBottom: 16 }}>
        Payment verified. See you at the final round!
      </div>
      <EntryPass data={pass} />
    </>
  );
}

/* ── Team panel (lead can edit unpaid members) ──────────────────────── */
type EditTarget = { mode: "add" } | { mode: "edit"; member: MemberRow };

function TeamPanel({ dash, setDash }: { dash: Dashboard; setDash: (d: Dashboard) => void }) {
  const { me, team, config } = dash;
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [error, setError] = useState("");
  const canEdit = me.is_leader && config.team_edits_open && team.status !== "withdrawn";

  const remove = async (m: MemberRow) => {
    if (!window.confirm(`Remove ${m.name} from the team? They will no longer be able to log in.`)) return;
    setError("");
    try {
      setDash(await api<Dashboard>(`me/team/members/${m.id}`, { method: "DELETE" }));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="ops-card">
      <div className="ops-card-head">
        <div>
          <h2 className="ops-h2">Your team</h2>
          <p className="ops-small">
            {team.paid} of {team.size} members paid
          </p>
        </div>
        {canEdit && team.size < team.max_size && (
          <button className="ops-btn ops-btn--sm" onClick={() => setEdit({ mode: "add" })}>
            + Add member
          </button>
        )}
      </div>
      <div className="ops-progress" style={{ marginBottom: 16 }}>
        <i style={{ width: `${team.size ? (team.paid / team.size) * 100 : 0}%` }} />
      </div>
      <div className="ops-members">
        {team.members.map((m) => (
          <div key={m.id} className={`ops-member ${m.id === me.id ? "is-me" : ""}`}>
            <div>
              <div className="ops-member-name">
                {m.name} {m.id === me.id && <span className="ops-small">(you)</span>}
              </div>
              {m.email && <div className="ops-small">{m.email}{m.phone ? ` · ${m.phone}` : ""}</div>}
            </div>
            <div className="ops-actions">
              {m.is_leader && <span className="ops-badge ops-badge--lead">Lead</span>}
              <Badge status={m.payment_status} />
              {canEdit && m.can_be_changed && (
                <>
                  <button className="ops-btn ops-btn--sm" onClick={() => setEdit({ mode: "edit", member: m })}>
                    Edit
                  </button>
                  {!m.is_leader && (
                    <button className="ops-btn ops-btn--sm ops-btn--danger" onClick={() => remove(m)}>
                      Remove
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      {error && <div className="ops-alert ops-alert--error" style={{ marginTop: 12 }}>{error}</div>}
      <p className="ops-small" style={{ marginTop: 14 }}>
        {me.is_leader && config.team_edits_open
          ? "The organisers have allowed changes: you can correct or replace members who haven't paid yet. Only do this with their permission. A replaced member's old login stops working."
          : "Need to fix a name or replace a member? Contact the organisers first. Changes are made only with their permission."}
      </p>
      {edit && <MemberModal target={edit} isLeadSelf={edit.mode === "edit" && edit.member.id === me.id} onClose={() => setEdit(null)} onSaved={(d) => { setDash(d); setEdit(null); }} />}
    </div>
  );
}

function MemberModal({ target, isLeadSelf, onClose, onSaved }: { target: EditTarget; isLeadSelf: boolean; onClose: () => void; onSaved: (d: Dashboard) => void }) {
  const initial = target.mode === "edit" ? target.member : null;
  const [form, setForm] = useState({ name: initial?.name || "", email: initial?.email || "", phone: initial?.phone || "", college: initial?.college || "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const d =
        target.mode === "add"
          ? await api<Dashboard>("me/team/members", { body: form })
          : await api<Dashboard>(`me/team/members/${target.member.id}`, { method: "PATCH", body: form });
      onSaved(d);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="ops-modal" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="ops-modal-card ops-form" onSubmit={save}>
        <h2 className="ops-h2">{target.mode === "add" ? "Add a member" : `Edit ${initial?.name}`}</h2>
        {target.mode === "edit" && !isLeadSelf && (
          <p className="ops-small">To replace this member with someone else, change the name, email and phone to the new person&apos;s details.</p>
        )}
        <label className="ops-field">
          <span>Full name</span>
          <input className="ops-input" required minLength={2} maxLength={80} value={form.name} onChange={set("name")} />
        </label>
        <label className="ops-field">
          <span>Email (they log in with this)</span>
          <input className="ops-input" type="email" required maxLength={254} value={form.email} onChange={set("email")} disabled={isLeadSelf} />
        </label>
        <div className="ops-row">
          <label className="ops-field">
            <span>Mobile</span>
            <input className="ops-input" type="tel" inputMode="tel" required maxLength={15} value={form.phone} onChange={set("phone")} />
          </label>
          <label className="ops-field">
            <span>College</span>
            <input className="ops-input" maxLength={120} value={form.college} onChange={set("college")} />
          </label>
        </div>
        {error && <div className="ops-alert ops-alert--error">{error}</div>}
        <div className="ops-actions" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ops-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="ops-btn ops-btn--primary" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
