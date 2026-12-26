/* Accommodation nights and price: shared by the participant dashboard and the organiser console. */
/* The only nights with accommodation. The server accepts just these (STAY_BEFORE / STAY_AFTER in services.py). */
export const STAY_BEFORE = "2027-02-04";
export const STAY_AFTER = "2027-02-06";
export const STAY_NIGHTS = [
  { date: STAY_BEFORE, short: "4 Feb", label: "Night of 4 February", hint: "Before the event" },
  { date: STAY_AFTER, short: "6 Feb", label: "Night of 6 February", hint: "After the event ends. Leave on the morning of 7 February" },
];
/* "18:30" → "6:30 PM" */
export const arrivalText = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
/* Per person per night, as on the college's Razorpay page. The server uses STAY_NIGHT_INR in services.py. */
export const STAY_NIGHT_INR = 350;
export const EVENT_HALL_RULE =
  "The event runs from 8 AM on 5 February to 8 PM on 6 February. You must stay in the event hall for the whole event: you can't go to the accommodation or leave the college during it, because you are our responsibility.";
export const stayNights = (dates: string[]) => STAY_NIGHTS.filter((n) => dates.includes(n.date)).map((n) => n.short).join(" and ");

