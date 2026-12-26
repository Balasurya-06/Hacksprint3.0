import type { NextRequest } from "next/server";
import { startMailWorker } from "@/lib/mailWorker";

/* Room for the mail worker, which runs after the answer was sent. */
export const maxDuration = 60;

/* ──────────────────────────────────────────────────────────────
   Same-origin gateway to the Django backend.
   The browser only ever talks to hacksprint.tech/api/…, so session
   cookies stay first-party and no CORS is needed. This route adds the
   shared secret (the backend refuses requests without it) and the
   visitor's real IP (for rate limiting), and forwards nothing else
   the backend doesn't need.
   ────────────────────────────────────────────────────────────── */

const BACKEND = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
const SECRET = process.env.PROXY_SHARED_SECRET || "";
const MAX_BODY = 3 * 1024 * 1024;

const FORWARD_REQUEST_HEADERS = ["cookie", "content-type", "x-csrftoken", "accept", "user-agent", "origin", "referer"];
const DROP_RESPONSE_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "set-cookie",
  "server",
  // Only for us. In the browser it would tell whether an email address is registered.
  "x-hs-mail-queued",
]);
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,64}$/;

function fail(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

async function forward(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  if (!SECRET && process.env.NODE_ENV === "production") {
    return fail(503, "The payment portal isn't configured yet.");
  }
  const { path } = await ctx.params;
  if (!path?.length || path.length > 8 || path.some((s) => !SAFE_SEGMENT.test(s) || s === "." || s === "..") || path[0] === "internal") {
    return fail(404, "Not found.");
  }

  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers.set(name, value);
  }
  // On Vercel x-real-ip / x-forwarded-for are set by the platform, not the visitor.
  const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
  if (ip) headers.set("x-hs-client-ip", ip);
  if (SECRET) headers.set("x-hs-proxy-secret", SECRET);

  let body: ArrayBuffer | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_BODY) return fail(413, "That file is too large (max 3 MB).");
    body = await req.arrayBuffer();
    if (body.byteLength > MAX_BODY) return fail(413, "That file is too large (max 3 MB).");
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${BACKEND}/api/${path.join("/")}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(28_000),
    });
  } catch {
    return fail(502, "Our server is busy right now. Please try again in a moment.");
  }

  startMailWorker(upstream.headers.has("x-hs-mail-queued"));

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!DROP_RESPONSE_HEADERS.has(key.toLowerCase())) out.set(key, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) out.append("set-cookie", cookie);
  // The public results list is the same for everyone and the whole crowd asks at the same second,
  // so the CDN may answer for a moment. Everything else is personal: never cached.
  const shared = req.method === "GET" && path.join("/") === "results" && upstream.ok && !out.has("set-cookie");
  if (shared) out.delete("vary");
  out.set("Cache-Control", shared ? "public, max-age=0, s-maxage=3" : "no-store, private");

  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
