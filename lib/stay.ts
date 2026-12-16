/* Accommodation requests: shared by the participant dashboard and the organiser console. */
export const STAY_STATUSES = ["requested", "arranged", "paid", "declined"] as const;
export type StayStatus = (typeof STAY_STATUSES)[number];
export type Stay = {
  id: number;
  men: number;
  women: number;
  nights: number;
  arrive_at: string;
  phone: string;
  note: string;
  status: StayStatus;
  reply: string;
  requested_by: string | null;
  created_at: string;
  updated_at: string;
};
export const STAY_LABEL: Record<StayStatus, string> = {
  requested: "Requested",
  arranged: "Arranged, payment due",
  paid: "Paid",
  declined: "Not possible",
};
/* Which existing badge colour each status uses. */
export const STAY_BADGE: Record<StayStatus, string> = { requested: "pending", arranged: "waitlist", paid: "verified", declined: "rejected" };
