export type PayStatus = "unpaid" | "pending" | "verified" | "rejected";

export const STATUS_LABEL: Record<PayStatus, string> = {
  unpaid: "Not paid",
  pending: "Verifying",
  verified: "Paid",
  rejected: "Rejected",
};

export default function PayStatusBadge({ status }: { status: PayStatus }) {
  return <span className={`ops-badge ops-badge--${status}`}>{STATUS_LABEL[status]}</span>;
}
