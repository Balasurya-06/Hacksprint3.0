import { OFFICIAL_CONTACTS, showPhone } from "@/lib/contacts";

/* Payment-scam warning for public pages. The numbers come from lib/contacts.ts. */
export default function ScamNotice() {
  return (
    <aside className="scam" aria-labelledby="scam-title">
      <div>
        <h2 id="scam-title">Beware of payment scams</h2>
        <p>
          Registration is free. Shortlisted teams pay the entry fee only through our college&apos;s official Razorpay link, shown after login in the participant dashboard. <b>Don&apos;t pay through any other link, QR code or number</b>, even from a WhatsApp group. The organisers are not responsible for money sent anywhere else.
        </p>
      </div>
      <div>
        <p className="scam-label">Official numbers only</p>
        <ul>
          {OFFICIAL_CONTACTS.map((n) => (
            <li key={n}>
              <a href={`tel:+91${n}`}>{showPhone(n)}</a>
            </li>
          ))}
        </ul>
        <p>If any other number asks you for money, tell us.</p>
      </div>
    </aside>
  );
}
