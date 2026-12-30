"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, ApiError, errorText, formatDate, initSession } from "@/lib/api";
import { FEE_INCLUDES, PAYMENTS_FROM } from "@/lib/fee";
import { arrivalText, EVENT_HALL_RULE, STAY_NIGHT_INR, stayNights } from "@/lib/stay";
import StayPicker, { NO_CHOICE, stayBody, type StayChoice, type StayRoom } from "@/components/ops/StayPicker";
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
  stay_arrival: string;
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
              <StayPaymentCard dash={dash} setDash={setDash} onPayEntry={() => openTab("payment")} />
              <AccommodationCard dash={dash} />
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
  unpaid: "Pay your entry fee and submit your details to confirm your seat.",
  pending: "Payment submitted. We're verifying it with the college's records.",
  verified: "You're confirmed. Your entry pass is ready.",
  rejected: "We couldn't verify your payment. Please check and resubmit.",
};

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
  const stays = stayClaims(me).filter((s) => s.status !== "rejected");
  const nights = stays.flatMap((s) => s.stay_dates).sort();
  const arrival = stays.find((s) => s.stay_arrival)?.stay_arrival;

  return (
    <div style={{ maxWidth: 960 }}>
      {config.announcement && (
        <div className="ops-alert ops-alert--warn" style={{ marginBottom: 14, whiteSpace: "pre-line" }}>
          <b>Announcement:</b> {config.announcement}
        </div>
      )}
      <section className="ops-card ops-card--accent" style={{ marginBottom: 18 }}>
        <p className="ops-muted" style={{ margin: 0 }}>{team.name} · {team.code}</p>
        <h1 className="ops-h1">Hi, {me.name.split(" ")[0]}</h1>
        <p style={{ margin: "0 0 16px", fontSize: "1.05rem" }}>
          {STATUS_TEXT[status]}
          {!verified && status !== "pending" && config.payment_deadline && <> Last date: <b>{formatDate(config.payment_deadline)}</b> ({countdown}).</>}
        </p>
        <button className={`ops-btn ${verified ? "ops-btn--good" : "ops-btn--primary"}`} onClick={() => go("payment")}>
          <Icon name={verified ? "ticket" : "rupee"} /> {verified ? "Open my entry pass" : status === "pending" ? "View my payment" : "Pay and submit details"}
        </button>
      </section>

      <div className="ops-facts">
        <button className={`ops-fact ${verified ? "is-good" : status === "rejected" ? "is-bad" : "is-warn"}`} onClick={() => go("payment")}>
          <small>Entry fee</small>
          <b>{STATUS_LABEL[status]}</b>
          <span>₹{config.fee_inr} per person</span>
        </button>
        <button className="ops-fact" onClick={() => go("stay")}>
          <small>Accommodation</small>
          <b>{nights.length ? `Night of ${stayNights(nights)}` : "Not chosen"}</b>
          <span>{nights.length ? (stays.every((s) => s.status === "verified") ? "Confirmed" : "Payment being checked") + (arrival ? `, reaching at ${arrivalText(arrival)}` : "") : "Optional"}</span>
        </button>
        <button className={`ops-fact ${team.size > 0 && team.paid === team.size ? "is-good" : ""}`} onClick={() => go("team")}>
          <small>My team</small>
          <b>{team.paid} of {team.size} paid</b>
          <span>See your team</span>
        </button>
      </div>
      <RuleNotice />
    </div>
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
        </div>
      </div>
    </>
  );
}

/* Call + WhatsApp for every official number. */
function OfficialNumbers({ message }: { message: string }) {
  return (
    <ul className="ops-contacts">
      {OFFICIAL_CONTACTS.map((c) => (
        <li key={c.phone}>
          <span>
            {c.name} · {c.role}
            <br />
            <b className="ops-mono">{showPhone(c.phone)}</b>
          </span>
          <span className="ops-actions">
            <a className="ops-btn ops-btn--sm" href={`tel:+91${c.phone}`}>
              <Icon name="phone" /> Call
            </a>
            <a className="ops-btn ops-btn--sm ops-btn--good" href={whatsappLink(c.phone, message)} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          </span>
        </li>
      ))}
    </ul>
  );
}

function AccommodationCard({ dash }: { dash: Dashboard }) {
  return (
    <div className="ops-card ops-card--stay" style={{ marginBottom: 18 }}>
      <h2 className="ops-h2">
        <Icon name="home" /> When can I stay?
      </h2>
      <ol className="ops-steps" style={{ margin: "14px 0" }}>
        <li><b>Night of 4 February:</b> yes, ₹{STAY_NIGHT_INR}</li>
        <li><b>5 February 8 AM to 6 February 8 PM:</b> no, everyone is in the event hall</li>
        <li><b>Night of 6 February:</b> yes, ₹{STAY_NIGHT_INR}. Leave on 7 February morning</li>
      </ol>
      <p className="ops-muted" style={{ margin: "0 0 10px" }}>Accommodation is optional. If you don&apos;t need it, pay only the ₹{dash.config.fee_inr} entry fee.</p>
      <p className="ops-muted" style={{ margin: 0 }}>{EVENT_HALL_RULE}</p>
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

/* Every payment that includes accommodation, whether paid with the entry fee or later. */
const stayClaims = (me: Dashboard["me"]) => [...(me.submission?.stay_dates.length ? [me.submission] : []), ...me.stay_payments];

/* Accommodation tab: what's already chosen, and paying for a night after the entry fee. */
function StayPaymentCard({ dash, setDash, onPayEntry }: { dash: Dashboard; setDash: (d: Dashboard) => void; onPayEntry: () => void }) {
  const { me } = dash;
  const entryPaid = me.payment_status === "pending" || me.payment_status === "verified";
  const claims = stayClaims(me);
  const taken = claims.filter((s) => s.status !== "rejected").flatMap((s) => s.stay_dates);
  return (
    <>
      <div className="ops-card ops-card--accent" style={{ marginBottom: 18 }}>
        <h2 className="ops-h2" style={{ marginBottom: 12 }}>My accommodation</h2>
        {claims.map((s) => (
          <div key={s.id} style={{ marginBottom: 14 }}>
            <div className="ops-actions">
              <b>Night of {stayNights(s.stay_dates)}</b> <Badge status={s.status} />
            </div>
            <p className="ops-muted" style={{ margin: "4px 0 0" }}>
              {s.stay_room === "women" ? "Women" : "Men"}
              {s.stay_arrival && ` · Reaching on 4 February at ${arrivalText(s.stay_arrival)}`}
              {s.status === "rejected" && s.reject_reason && ` · ${s.reject_reason}`}
            </p>
          </div>
        ))}
        {!entryPaid ? (
          <>
            <p style={{ margin: "0 0 12px" }}>You choose accommodation when you pay the entry fee.</p>
            <button className="ops-btn ops-btn--primary" onClick={onPayEntry}>Go to payment</button>
          </>
        ) : taken.length >= 2 ? (
          <p style={{ margin: 0 }}>You have chosen both nights. Nothing more to pay.</p>
        ) : (
          <details>
            <summary className="ops-link" style={{ cursor: "pointer" }}>{taken.length ? "Add the other night" : "I need accommodation"}</summary>
            <div style={{ marginTop: 18 }}>
              {/* A new form after each submission, so an old payment ID is never left in it. */}
              <PaymentPanel key={claims.length} dash={dash} setDash={setDash} purpose="stay" taken={taken} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}

/* Two parts: pay on the college page, then come back and tell us about it. */
function PaymentPanel({ dash, setDash, purpose, taken = [] }: { dash: Dashboard; setDash: (d: Dashboard) => void; purpose: "entry" | "stay"; taken?: string[] }) {
  const { me, team, config, payment_url } = dash;
  const entry = purpose === "entry";
  const fee = entry ? config.fee_inr : 0;
  const sub = me.submission;
  const [stay, setStay] = useState<StayChoice>(NO_CHOICE);
  const [txn, setTxn] = useState("");
  // Filled in from what we already know; they only correct it to match what they typed on the college page.
  const [payer, setPayer] = useState<Payer>({ payer_name: me.name, college: me.college || "", department: "", team_name: team.name, email: me.email, phone: me.phone || "", phone2: "", ...sub?.payer });
  const [paidOn, setPaidOn] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // 2026-12-26, always in Indian time
  const total = fee + STAY_NIGHT_INR * stay.days;

  if (entry && me.payment_status === "pending" && sub) {
    return (
      <div className="ops-form">
        <div className="ops-alert">We&apos;ve got your details and are checking them with the college. You&apos;ll get an email when your entry pass is ready, usually within a day.</div>
        <dl className="ops-kv">
          <dt>Payment ID</dt>
          <dd className="ops-mono">{sub.transaction_id}</dd>
          <dt>Amount</dt>
          <dd>₹{sub.amount_inr}</dd>
          <dt>Accommodation</dt>
          <dd>{sub.stay_dates.length ? `Night of ${stayNights(sub.stay_dates)}` : "Not needed"}</dd>
          {sub.stay_arrival && <><dt>Reaching</dt><dd>4 February, {arrivalText(sub.stay_arrival)}</dd></>}
          <dt>Submitted</dt>
          <dd>{formatDate(sub.created_at)}</dd>
        </dl>
        <p className="ops-muted">Something wrong? Email us your receipt and team code.</p>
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
      setDash(await api<Dashboard>("me/payment", { body: { transaction_id: txn.trim(), ...payer, paid_on: paidOn, purpose, ...stayBody(stay) } }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof Payer, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="ops-field">
      <span>{label}</span>
      <input className="ops-input" required minLength={2} maxLength={80} value={payer[key]} onChange={(e) => setPayer({ ...payer, [key]: e.target.value })} {...props} />
    </label>
  );

  return (
    <>
      {entry && me.payment_status === "rejected" && sub && (
        <div className="ops-alert ops-alert--error" style={{ marginBottom: 18 }}>
          We couldn&apos;t verify <b className="ops-mono">{sub.transaction_id}</b>: {sub.reject_reason} Please check your receipt and submit again.
        </div>
      )}

      <section style={{ marginBottom: 28 }}>
        <h3 className="ops-h2 ops-part"><i>1</i> Pay on the college page</h3>
        <ul className="ops-rules" style={{ marginBottom: 14 }}>
          {entry && (
            <li>
              <Icon name="ticket" />
              <span><b>Entry fee ₹{fee}, for everyone.</b> Includes {FEE_INCLUDES}.</span>
            </li>
          )}
          <li>
            <Icon name="home" />
            <span><b>Accommodation, {entry ? "only if you need it" : "per person"}:</b> 1 day ₹{STAY_NIGHT_INR}{taken.length === 0 && <>, 2 days ₹{STAY_NIGHT_INR * 2}</>}. Only the nights of 4 and 6 February.</span>
          </li>
        </ul>
        {payment_url && (
          <>
            <a className="ops-btn ops-btn--primary ops-btn--block" href={payment_url} target="_blank" rel="noopener noreferrer">
              Open the college payment page ↗
            </a>
            <p className="ops-muted" style={{ margin: "10px 0 0" }}>
              Pay for yourself only. Copy the <b>payment ID</b> from your receipt, then come back here. Official link: <span className="ops-mono" style={{ overflowWrap: "anywhere" }}>{payment_url}</span>
            </p>
          </>
        )}
      </section>

      <form className="ops-form" onSubmit={submit} style={{ paddingTop: 24, borderTop: "1px solid var(--line)" }}>
        <h3 className="ops-h2 ops-part" style={{ marginBottom: 0 }}><i>2</i> After paying, submit your details</h3>

        <p className="ops-legend">What did you pay for?</p>
        <StayPicker value={stay} fee={fee} taken={taken} onChange={(c) => { setStay(c); setConfirm(false); }} />
        <p className="ops-muted" style={{ margin: 0 }}>Tick the same items you ticked on the college page. We check this with the college: if you tick 2 days but paid for 1 day (₹{STAY_NIGHT_INR}), only 1 day is approved.</p>

        <p className="ops-legend">Your payment</p>
        <div className="ops-row">
          <label className="ops-field">
            <span>Payment ID</span>
            <input className="ops-input ops-mono" required minLength={6} maxLength={60} value={txn} onChange={(e) => setTxn(e.target.value)} placeholder="pay_XXXXXXXXXXXXXX" autoComplete="off" spellCheck={false} />
          </label>
          <label className="ops-field">
            <span>Payment date</span>
            <input className="ops-input" type="date" required min={PAYMENTS_FROM} max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </label>
        </div>
        <p className="ops-muted" style={{ margin: 0 }}>The payment ID is on the success screen and in the email or SMS from Razorpay. It usually starts with pay_.</p>

        <p className="ops-legend">Same details as on the college page</p>
        <div className="ops-row">
          {field("payer_name", "Payer name", { autoComplete: "name" })}
          {field("team_name", "Team name")}
        </div>
        <div className="ops-row">
          {field("college", "College name", { maxLength: 120 })}
          {field("department", "Department")}
        </div>
        {field("email", "Email", { type: "email", maxLength: 254 })}
        <div className="ops-row">
          {field("phone", "Mobile phone", { type: "tel", inputMode: "tel", minLength: 10, maxLength: 15 })}
          {field("phone2", "Mobile number 2 (optional)", { type: "tel", inputMode: "tel", required: false, minLength: 10, maxLength: 15 })}
        </div>

        <label className="ops-check">
          <input type="checkbox" required checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
          <span>I paid <b>₹{total}</b> for myself ({me.name}) and this payment ID is mine.</span>
        </label>
        {error && <div className="ops-alert ops-alert--error" role="alert">{error}</div>}
        {/* Not disabled when something is missing: the browser then points at the empty field. */}
        <button className="ops-btn ops-btn--good ops-btn--block" disabled={busy}>
          {busy ? "Submitting…" : "Submit"}
        </button>
      </form>
    </>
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
