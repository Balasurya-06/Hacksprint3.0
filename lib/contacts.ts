/* The official contacts: the only ones participants should trust.
   Add one here and it appears on the home page, the contact page, the FAQ/chatbot and the participant dashboard. */
export const OFFICIAL_CONTACTS = [
  { name: "Ramya Mam", role: "Faculty Coordinator", phone: "9345049292" },
  { name: "Bala Surya", role: "Lead Organizer", phone: "9597075831" },
  { name: "Harini", role: "Organizer", phone: "9361827974" },
  { name: "Aravind", role: "Organizer", phone: "7373250006" },
];

export const LEAD_ORGANIZER = OFFICIAL_CONTACTS[1];

/* Every official email is sent from one of these. */
export const OFFICIAL_EMAILS = [
  { label: "Event", email: "hacksprint.official@gmail.com" },
  { label: "Lead Organizer", email: "balasurya9597@gmail.com" },
  { label: "Faculty Coordinator", email: "ramya.amirthalingam@kahedu.edu.in" },
];

/** "9597075831" → "+91 95970 75831" */
export const showPhone = (n: string) => `+91 ${n.slice(0, 5)} ${n.slice(5)}`;
export const whatsappLink = (n: string, text: string) => `https://wa.me/91${n}?text=${encodeURIComponent(text)}`;
