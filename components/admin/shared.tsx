"use client";

import { useEffect, type ReactNode } from "react";

export type Role = "admin" | "coordinator";
export type StaffUser = { username: string; display_name: string; role: Role; permissions: string[] };
/** can(null) → admin only; can("payments") → admin or a coordinator with that permission. */
export type Can = (perm: string | null) => boolean;
export type PayStatus = "unpaid" | "pending" | "verified" | "rejected";
export type TeamStatus = "shortlisted" | "waitlist" | "withdrawn";

export type Submission = {
  id: number;
  transaction_id: string;
  amount_inr: number;
  paid_on: string | null;
  status: "pending" | "verified" | "rejected";
  reject_reason: string;
  created_at: string;
  reviewed_at: string | null;
};

export type AdminMember = {
  id: number;
  name: string;
  email: string;
  phone: string;
  college: string;
  is_leader: boolean;
  payment_status: PayStatus;
  submission: Submission | null;
  /* Verified their email and chose a password. */
  account_ready: boolean;
  invited_at: string | null;
  last_login_at: string | null;
  pass_code: string | null;
  checked_in_at: string | null;
};

export type AdminTeam = {
  id: number;
  code: string;
  name: string;
  status: TeamStatus;
  track: string;
  notes: string;
  members: AdminMember[];
  paid: number;
};

export type Match = {
  found: boolean;
  receipt_id?: number;
  amount?: string | null;
  amount_ok?: boolean;
  /* Set when they paid for fewer nights than they chose. */
  nights_paid?: number | null;
  status?: string;
  status_ok?: boolean;
  payer_name?: string;
  email?: string;
  phone?: string;
  paid_at?: string;
  email_match?: boolean;
  phone_match?: boolean;
  /* Matches only what they typed with the claim, which proves nothing by itself. */
  typed_match?: boolean;
  exact?: boolean;
};

export type PaymentRow = Submission & {
  purpose: "entry" | "stay";
  stay_dates: string[];
  stay_room: string;
  stay_arrival: string;
  payer: Partial<Record<"payer_name" | "college" | "department" | "team_name" | "email" | "phone" | "phone2", string>>;
  member: { id: number; name: string; email: string; phone: string; is_leader: boolean };
  team: { id: number; code: string; name: string };
  payer_note: string;
  admin_note: string;
  recorded_by_admin: boolean;
  reviewed_by: string | null;
  match: Match;
  case_mismatch_with: string | null;
};

export const PAY_LABEL: Record<PayStatus, string> = { unpaid: "Not paid", pending: "Pending", verified: "Verified", rejected: "Rejected" };

export function PayBadge({ status }: { status: PayStatus }) {
  return <span className={`ops-badge ops-badge--${status}`}>{PAY_LABEL[status]}</span>;
}

export function TeamBadge({ status }: { status: TeamStatus }) {
  return <span className={`ops-badge ops-badge--${status}`}>{status}</span>;
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ops-modal-card" style={wide ? { width: "min(820px, 100%)" } : undefined}>
        <div className="ops-card-head">
          <h2 className="ops-h2">{title}</h2>
          <button className="ops-btn ops-btn--sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Notice({ kind, children, onClose }: { kind: "ok" | "error" | "warn" | "info"; children: ReactNode; onClose?: () => void }) {
  return (
    <div className={`ops-alert ${kind === "info" ? "" : `ops-alert--${kind}`}`} style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 14 }}>
      <div>{children}</div>
      {onClose && (
        <button className="ops-link" onClick={onClose} aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}
