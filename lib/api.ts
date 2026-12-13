/* Browser helper for the /api gateway: JSON in/out, CSRF header, friendly errors. */

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

function readCsrf(): string {
  const hit = document.cookie.split("; ").find((c) => c.startsWith("hs_csrf="));
  return hit ? decodeURIComponent(hit.slice(8)) : "";
}

let sessionInit: Promise<unknown> | null = null;
export function initSession<T = unknown>(): Promise<T> {
  sessionInit ??= fetch("/api/session", { credentials: "same-origin", cache: "no-store" })
    .then((r) => r.json())
    .catch((e) => {
      sessionInit = null;
      throw e;
    });
  return sessionInit as Promise<T>;
}

type Options = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown; form?: FormData };

export async function api<T = Record<string, unknown>>(path: string, opts: Options = {}): Promise<T> {
  const method = opts.method || (opts.body !== undefined || opts.form ? "POST" : "GET");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    if (!readCsrf()) await initSession();
    headers["X-CSRFToken"] = readCsrf();
  }
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`/api/${path.replace(/^\//, "")}`, { method, headers, body, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    throw new ApiError(typeof data.error === "string" ? data.error : `Request failed (${res.status}).`, res.status, data);
  }
  return data as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong.";
}

export function formatDate(iso: string | null | undefined, withTime = true): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : { year: "numeric" }),
  });
}
