# HackSprint 3.0 — Final-round payments backend (Django)

Every participant has their own login (email verified with a code, plus a password they choose). They pay ₹500 each on the college's
Razorpay/DigiCampus page, and submit their transaction ID. Organisers match each ID
against the college's payment report and verify it. Only then is the member's
personal QR entry pass unlocked, and it can be used only once at the gate.

```
Browser ──► hacksprint.tech (Next.js on Vercel)
              /results  /portal  /admin
              /api/*  ──(secret header + real IP)──►  Django API (this folder) ──► PostgreSQL
```

The browser never talks to Django directly. Django refuses any `/api` request
that doesn't carry `PROXY_SHARED_SECRET`, so the backend can't be called around the site.

## Pages

| URL | Who | What |
|---|---|---|
| `/#results` | Public | Countdown to the time the admin set, then every team's result appears at once |
| `/results` | Public | Shortlisted teams + waitlist (names and codes only, no contact details) |
| `/portal` | Participants | Personal login (emailed code once, then own password), official college payment link, submit payment ID + the same details as the college form + accommodation nights, status, team changes (lead), entry pass |
| `/admin` | Admin / coordinators | Overview, payment verification, college payment list, teams, medical notes, gate check-in, coordinators, settings, activity log |

**Who can log in to `/portal`:** any member of a team with status *shortlisted*, as soon as the admin
adds them, even before the results are published. Waitlist teams can't log in until you move them to shortlisted.

**Participant logins** (`portal/accounts.py`): "First time here?" and "Forgot password?" both email a 6-digit code
(10 minutes, 5 tries, one use). Typing it verifies the email; then the person chooses their own password, which logs out
their other devices. Nobody reaches the dashboard without both. The old shared password (`PARTICIPANT_COMMON_PASSWORD`,
now optional) only starts this same setup, for people who got it in an earlier invitation.

**Team changes:** the lead adds members directly (up to 5), and the new member gets an email to set up their login.
Editing or removing a member only files a request, which an **admin** approves or rejects under **Member changes**.
Someone who submitted a payment can't be removed. If an approved edit changes the email, the seat belongs to the new
person: they must verify and choose a password, the old medical note is erased and the old entry pass stops working.
**Settings → Allow team leads to change their team** closes all of this; so does the payment deadline.

**Entry passes are personal:** each member pays and gets their own pass once their own payment is verified. Teammates
who haven't paid don't hold it up.

**Admin login:** the addresses in `ADMIN_LOGIN_EMAILS` (comma-separated) log in at `/admin` with the shared admin password (`ADMIN_COMMON_PASSWORD`) and get full access. An admin account is created for each address on first login. Coordinators (created by an admin in the console) use a username and password.

**Roles:** the **admin** can do everything. **Coordinators** are created by the
admin in the console (Coordinators → Add) with ticked permissions: overview, payments, receipts,
teams_view, teams_edit, emails, checkin, medical, export, audit. Settings, managing coordinators and
undoing payment decisions are always admin-only. Changing a coordinator's access logs them out.

## Run locally

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt     # macOS/Linux: .venv/bin/pip
cp .env.example .env                               # DJANGO_DEBUG=true
.venv/Scripts/python manage.py migrate
.venv/Scripts/python manage.py createcachetable
.venv/Scripts/python manage.py seed_demo           # demo teams + admin/gate logins (DEBUG only)
.venv/Scripts/python manage.py runserver 127.0.0.1:8000
```

In the project root, `.env.local` needs:

```
BACKEND_URL=http://127.0.0.1:8000
PROXY_SHARED_SECRET=<same value as backend/.env>
```

Then `npm run dev` and open http://localhost:3000/portal (log in as `arun@example.com`;
choose "First time here?"; the backend's terminal prints the code) and http://localhost:3000/admin.

Tests: `.venv/Scripts/python manage.py test portal`

## Deploy

1. **Database:** create a PostgreSQL database (Neon, Supabase, Render or Railway). Copy its URL.
2. **Backend host** (Render / Railway / any Python host), root directory `backend`:
   - Build: `pip install -r requirements.txt && python manage.py collectstatic --noinput`
   - Release/pre-deploy: `python manage.py migrate && python manage.py createcachetable`
   - Start: `gunicorn config.wsgi --workers 3 --timeout 30 --bind 0.0.0.0:$PORT`
   - Set `DJANGO_ALLOWED_HOSTS` to include the hostname used by `BACKEND_URL` (for example, `api.hacksprint.tech`).
   - Environment: every production variable in `.env.example`. The server **refuses to
     start** if the secret key, allowed hosts, database, proxy secret, admin password (`ADMIN_COMMON_PASSWORD`, 12+) or email settings are missing.
3. **Vercel** (the website), under Project → Settings → Environment Variables:
   - `BACKEND_URL=https://<your-backend-host>` (https!)
   - `PROXY_SHARED_SECRET=<exactly the same value as the backend>`
   - Redeploy.
4. **Create logins** on the backend host's shell:
   ```bash
   # Admins: set ADMIN_LOGIN_EMAILS and ADMIN_COMMON_PASSWORD, then log in at /admin (nothing to create).
   python manage.py create_staff gate1 --role coordinator --perms checkin          # optional: or add coordinators in the console
   ```
   - If the backend is on Vercel too: `backend/vercel.json` picks its region. Keep it in the **same region as the
     database** (now `hnd1`, Tokyo, next to Supabase `ap-northeast-1`), because one page makes several database trips.
     If the database moves, change it. Admin console → Settings → **Check database speed** should say a few ms.
   - Supabase: use the **transaction pooler** (port `6543`) in `DATABASE_URL`. The session pooler (port `5432`) allows
     only a few connections and can run out when everyone opens the results together.
   - `DB_POOL=false` turns connection sharing off, `DB_POOL_MAX` sets its size (3).
   - `ERROR_ALERT_EMAILS` (comma-separated): who is emailed when the site breaks. Default: `ADMIN_LOGIN_EMAILS`.
   - **Run `python manage.py migrate` before deploying** a version with new files in `portal/migrations`.
5. Health check: `https://<backend>/api/health` → `{"ok": true}`.

### Email

Every email goes through a queue (`portal/mailer.py`). It is saved in the database together with the change it is about,
its id goes on a Redis queue (Upstash: `KV_REST_API_URL` and `KV_REST_API_TOKEN` on the **backend** project), and a worker
sends it. Vercel has no always-on process, so the website starts the worker right after any request that queued an email,
about once a minute while the site is in use, and daily by cron (`/api/cron/mail`; optionally set `CRON_SECRET` on the
website project). Failures are retried for about 18 hours. If Redis is down, the worker reads the database instead.
**Overview → Emails** shows what is waiting, sent and failed, with a retry button.

`MAIL_BULK_STOP_AT` (120): invitations pause after this many emails of any kind in 24 hours, so login codes still fit under
the mail service's daily limit. Set 0 if yours has no such limit.

We send through **Brevo** (free plan: 300 emails a day) from our own domain. Any other SMTP service works with the same
variables. Set them on the backend project:

```
EMAIL_HOST=smtp-relay.brevo.com
EMAIL_PORT=587
EMAIL_HOST_USER=<SMTP login from Brevo → SMTP & API>
EMAIL_HOST_PASSWORD=<SMTP key from the same page, not an API key>
DEFAULT_FROM_EMAIL=HackSprint 3.0 <no-reply@hacksprint.tech>
EMAIL_REPLY_TO=hacksprint.official@gmail.com
```

`hacksprint.tech` must first be verified in Brevo with the DNS records it shows (DKIM, DMARC). Don't send through a Gmail
account: Gmail blocked our mail for missing DKIM (error 5.7.30), and "sent" in the console only means the mail server accepted it. Look for bounces in Brevo's logs.

Test the settings with `python manage.py sendtestemail you@example.com`.

80 teams ≈ 400 people, and nobody can log in for the first time without their emailed code. Instead of inviting everyone
by email, share the `/portal` link on WhatsApp in batches of 20–30 teams a day.

## Go-live checklist

- [ ] Ask the college accounts office for a **daily payment report** (CSV/Excel) with payment ID, amount, status, email, phone, and the fee items chosen if possible.
- [ ] Paste the college's Razorpay link in **Settings → Payment link** and open it once to check it. Participants see exactly this address, and a QR code made from it, as the only official link.
- [ ] **Teams & members → ⬇ Excel template**. Fill one row per team (Team Name, College, Track, Team Status, Lead Name/Email/Phone, Member 2–5 Name/Email/Phone), then **Import → Check file → Import**.
- [ ] Set **payment deadline** and an announcement, switch on **Accept payments**, then **Overview → Publish results**.
- [ ] Add coordinators (e.g. "Payment verifier" preset = payments + receipts) under **Coordinators**.
- [ ] Do one real ₹500 payment yourselves end to end before announcing.
- [ ] **Overview → Email invitations**, then post the `/results` link on WhatsApp / Instagram / communities.
- [ ] Every day: upload the college report → **Verify payments** → verify exact matches (ID, amount, status and the member's registered email), look at **Check who paid** by hand (ask for the receipt: anyone can copy a payment ID from a screenshot), reject what isn't there after 24 h. The expected amount follows what each person chose: ₹500 entry, ₹850 with one night, ₹1200 with both, or ₹350 / ₹700 for accommodation added later. If someone chose 2 nights but paid for 1, use **Verify, 4 Feb only** or **Verify, 6 Feb only**. **Accommodation** lists who paid for which night.
- [ ] Event day: switch on **Open gate check-in**, volunteers log in on phones at `/admin` → Gate check-in (works on iPhone and Android).
- [ ] Take a database backup (your Postgres provider's snapshot) every evening and before the event.

## Security summary

- Participants: verified email + own password (hashed, 8+ characters, common ones refused). Codes are stored only as a hash. Logins, codes and tries are rate-limited per email and per IP, and answers don't reveal who is registered. A new password or email ends every open session.
- Admins: registered admin email + one shared password. 6 failures lock that email on that network for 15 minutes. Changing the password does not end open sessions (up to 10 hours).
- Organisers: Django password hashing, minimum 12-character passwords, 15-minute lockout after 6 failures, 10-hour sessions.
- Session cookie is HttpOnly + Secure + SameSite. CSRF is checked on every change. HSTS, no-sniff and frame-deny headers are set, and `/api` answers are never cached.
- Backend reachable only through the website (shared secret, constant-time compare). The Django admin is off unless `ENABLE_DJANGO_ADMIN=true`.
- Database rules: a transaction ID can back only one live claim; a member has at most one for the entry fee, and no accommodation night is paid for twice; a team has one lead. Verification runs in locked transactions, so a double click or two organisers can't double-issue a pass.
- A pass is issued only by an organiser's verify action. The QR holds a random code checked on the server, so screenshots or edited images can't create entries, and each code checks in once.
- Teammates' contact details are visible only to the team lead. `/results` shows team names only.
- Every login, decision, edit, import and check-in is recorded in the activity log with actor and IP.
- CSV export is protected against spreadsheet formula injection.
