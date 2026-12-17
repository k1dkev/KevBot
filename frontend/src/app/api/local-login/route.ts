import { NextRequest, NextResponse } from "next/server";

// This route is only enabled by the local dataset compose file. Never expose the
// API's development secret to browser code.
export async function POST(request: NextRequest) {
  const origin = process.env.NEXT_PUBLIC_FRONTEND_URL;
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.LOCAL_DEV_LOGIN_ENABLED !== "true" ||
    !origin ||
    !process.env.DEV_AUTH_SECRET ||
    !process.env.INTERNAL_API_URL
  ) {
    return new NextResponse(null, { status: 404 });
  }
  if (request.headers.get("origin") !== origin || request.headers.get("content-type") !== "application/json") {
    return new NextResponse(null, { status: 403 });
  }
  let discordId: unknown;
  let createPreview: unknown;
  try {
    ({ discordId, createPreview } = await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  if (typeof discordId !== "string" || !/^\d{1,20}$/.test(discordId)) {
    return NextResponse.json({ error: "Enter a Discord user ID." }, { status: 400 });
  }
  try {
    if (createPreview === true && discordId === "123456789012345678") {
      const created = await fetch(`${process.env.INTERNAL_API_URL}/v1/dev/users`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-dev-auth-secret": process.env.DEV_AUTH_SECRET },
        body: JSON.stringify({ discord_id: discordId, discord_username: "localpreview" }),
        signal: AbortSignal.timeout(5000),
      });
      if (!created.ok && created.status !== 409) throw new Error("Could not create preview user");
    }
    const response = await fetch(`${process.env.INTERNAL_API_URL}/v1/dev/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-dev-auth-secret": process.env.DEV_AUTH_SECRET },
      body: JSON.stringify({ discord_id: discordId }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const cookie = response.headers.get("set-cookie");
    if (!response.ok || !cookie) {
      return NextResponse.json(
        {
          error:
            response.status === 404
              ? "No user with that Discord ID exists in this dataset."
              : "Could not create a local session.",
        },
        { status: response.status === 404 ? 404 : 502 },
      );
    }
    const result = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    result.headers.append("Set-Cookie", cookie);
    return result;
  } catch {
    return NextResponse.json({ error: "The local API is unavailable." }, { status: 503 });
  }
}
