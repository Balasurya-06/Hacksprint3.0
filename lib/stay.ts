/* Accommodation requests: shared by the participant dashboard and the organiser console. */
/* The only nights with accommodation. The server accepts just these (STAY_BEFORE / STAY_AFTER in views_event.py). */
export const STAY_BEFORE = "2027-02-04";
export const STAY_AFTER = "2027-02-06";
export const STAY_NIGHTS = [
  { date: STAY_BEFORE, short: "4 Feb", label: "Night of 4 February", hint: "Before the event" },
  { date: STAY_AFTER, short: "6 Feb", label: "Night of 6 February", hint: "After the event ends" },
];
export const stayNights = (dates: string[]) => STAY_NIGHTS.filter((n) => dates.includes(n.date)).map((n) => n.short).join(" and ");

export const STAY_STATUSES = ["requested", "arranged", "paid", "declined"] as const;
export type StayStatus = (typeof STAY_STATUSES)[number];
export type Stay = {
  id: number;
  men: number;
  women: number;
  nights: number;
  dates: string[];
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
