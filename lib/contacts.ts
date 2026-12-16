/* The official event coordinator numbers: the only ones participants should trust.
   Add a number here and it appears everywhere in the participant dashboard. */
export const OFFICIAL_CONTACTS = ["9597075831", "7373250006"];

/** "9597075831" → "+91 95970 75831" */
export const showPhone = (n: string) => `+91 ${n.slice(0, 5)} ${n.slice(5)}`;
export const whatsappLink = (n: string, text: string) => `https://wa.me/91${n}?text=${encodeURIComponent(text)}`;
