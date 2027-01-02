"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "./api";

export type ResultTeam = { code: string; name: string; college: string; track?: string };
export type Results = {
  published: boolean;
  shortlisted: ResultTeam[];
  waitlist: ResultTeam[];
  config: { results_reveal_at: string; fee_inr: number; payment_deadline: string | null };
  server_time: string;
};

/** Loads the results and, while they're locked, counts down on the server's
    clock and fetches the full list the moment the admin's time arrives. */
export function useResults(path: "results" | "admin/results/preview" = "results") {
  const [data, setData] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState<number | null>(null);

  const load = useCallback(
    () =>
      api<Results>(path)
        .then((r) => {
          setSkew(new Date(r.server_time).getTime() - Date.now());
          setData(r);
          setError("");
        })
        .catch((e) => setError(errorText(e))),
    [path],
  );

  const published = !!data?.published;
  const revealAt = data ? new Date(data.config.results_reveal_at).getTime() : null;
  const due = !published && revealAt !== null && now !== null && now >= revealAt;

  useEffect(() => {
    if (published) return;
    const tick = () => setNow(Date.now() + skew);
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [published, skew]);

  /* On load, and again the second the time arrives. In between, a slow check
     picks up a changed time or "publish now" on pages that are already open. */
  const waiting = data !== null && !due;
  useEffect(() => {
    if (published) return;
    if (!waiting) load();
    const t = window.setInterval(load, waiting ? 60_000 : 8_000);
    return () => window.clearInterval(t);
  }, [published, waiting, load]);

  return { data, error, published, revealAt, due, msLeft: revealAt !== null && now !== null ? Math.max(0, revealAt - now) : null };
}

/** "5 January 2027, 5:00 pm IST", whatever timezone the device is in. */
export function formatIST(at: string | number): string {
  return `${new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })} IST`;
}
