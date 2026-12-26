import type { NextRequest } from "next/server";
import { startMailWorker } from "@/lib/mailWorker";

export const maxDuration = 60;

/* Daily safety net (vercel.json → crons) for emails still waiting when nobody is using the site.
   Set CRON_SECRET in Vercel to refuse everyone else; it only empties our own queue either way. */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  startMailWorker(Boolean(secret));
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
