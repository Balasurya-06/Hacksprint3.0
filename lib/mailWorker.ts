import { after } from "next/server";

/* ──────────────────────────────────────────────────────────────
   Starts the backend's mail worker (backend/portal/mailer.py).
   Vercel has no always-running process, so the worker runs after our
   answers have been sent: nobody waits for an email to go out.
   Server only.
   ────────────────────────────────────────────────────────────── */

const BACKEND = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const SECRET = process.env.PROXY_SHARED_SECRET || "";
const RETRY_CHECK_MS = 60_000;
const KEEP_GOING_MS = 40_000; // stays inside the routes' maxDuration

let lastRun = 0;

/* queued: an email was just saved. Otherwise look for retries, at most once a minute on this server. */
export function startMailWorker(queued: boolean) {
  if (!queued && Date.now() - lastRun < RETRY_CHECK_MS) return;
  lastRun = Date.now();
  after(runMailWorker);
}

async function runMailWorker() {
  const started = Date.now();
  while (Date.now() - started < KEEP_GOING_MS) {
    try {
      const res = await fetch(`${BACKEND}/api/internal/mail`, {
        method: "POST",
        headers: { "x-hs-proxy-secret": SECRET, "x-hs-worker": SECRET },
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(28_000),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const { sent, remaining } = (await res.json()) as { sent: number; remaining: number };
      if (!remaining) return;
      if (!sent) await new Promise((r) => setTimeout(r, 1500)); // other workers are busy with the queue
    } catch (e) {
      // Nothing is lost: the emails stay queued and the next run picks them up.
      console.error("Mail worker:", e instanceof Error ? e.message : e);
      return;
    }
  }
}
