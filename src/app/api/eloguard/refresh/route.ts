import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { refreshExtensionSession } from "@/lib/api/extensionRefresh";

/**
 * POST /api/eloguard/refresh — the Eloguard extension renews its session with its refresh token (docs 10, 2026-12-15).
 * The same mechanism as /api/care/extension/refresh (refreshExtensionSession, one implementation), under its own
 * rate-limit id. No auth gate: the refresh token IS the credential. Whether the company may use Eloguard is checked
 * on every assess call, so a renewed session gains nothing a refused company could use.
 */
export const runtime = "nodejs";

const Schema = z.object({ refresh_token: z.string().min(1).max(4096) }).strict();

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "eloguard-refresh", windowMs: 60_000, max: 20 });
  if (limited) return limited;

  const body = await readBody(req, Schema);
  if (body instanceof NextResponse) return body;

  const result = await refreshExtensionSession(body.refresh_token);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ access_token: result.accessToken, refresh_token: result.refreshToken });
}
