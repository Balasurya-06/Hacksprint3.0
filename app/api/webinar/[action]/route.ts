const commands = new Set(["watch","watch-pulse","watch-leave","start", "stop", "join", "role", "promote", "restrict", "pin", "hand", "chat-send", "chat-edit", "chat-delete", "chat-pin"]);

async function forward(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (request.method === "GET" ? action !== "status" : !commands.has(action)) {
    return new Response(null, { status: 404 });
  }

  const origin = process.env.WEBINAR_API_ORIGIN?.trim() ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3001" : "");
  if (!origin) {
    return Response.json({ error: "Webinar service is not configured." }, { status: 503 });
  }

  const headers = new Headers();
  for (const name of ["authorization", "content-type", "x-vercel-forwarded-for"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  try {
    const upstream = await fetch(new URL("/webinar/" + action, origin), {
      method: request.method,
      headers,
      body: request.method === "POST" ? await request.text() : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(28000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json({ error: "Webinar service is unavailable." }, { status: 502 });
  }
}

export const GET = forward;
export const POST = forward;
