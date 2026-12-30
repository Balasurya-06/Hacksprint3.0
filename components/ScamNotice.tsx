import { LEAD_ORGANIZER, OFFICIAL_CONTACTS, OFFICIAL_EMAILS, showPhone } from "@/lib/contacts";
import "@/app/scam-notice.css";

/* Payment-scam warning + official contacts for public pages (home and contact).
   The names, numbers and emails come from lib/contacts.ts. */
export default function ScamNotice() {
  return (
    <aside className="vn" aria-labelledby="vn-title">
      <div>
        <p className="hs-eyebrow">Safety notice</p>
        <h2 id="vn-title" className="hs-title">
          Verify before <span className="hs-accent">you pay.</span>
        </h2>
        <p className="vn-lead">
          Confirm the payment link with our Lead Organizer, <b>{LEAD_ORGANIZER.name}</b>, before you pay. Trust only the contacts listed here.
        </p>
        <p className="vn-disclaimer">
          <b>We are not responsible</b> for any financial loss, fraud or scam caused by unauthorized calls, messages, emails or payment links.
        </p>
      </div>
      <div className="vn-panel">
        <h3>Official contacts</h3>
        <ul>
          {OFFICIAL_CONTACTS.map((c) => (
            <li key={c.phone}>
              <span>
                <b>{c.name}</b>
                {c.role}
              </span>
              <a href={`tel:+91${c.phone}`}>{showPhone(c.phone)}</a>
            </li>
          ))}
        </ul>
        <h3>Official emails</h3>
        <ul className="vn-mails">
          {OFFICIAL_EMAILS.map((e) => (
            <li key={e.email}>
              <a href={`mailto:${e.email}`}>{e.email}</a>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
