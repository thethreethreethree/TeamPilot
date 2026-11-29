import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { sharingEnabled } from "@/lib/coach/remote/shareLinks";
import { readSharedCall } from "@/lib/coach/remote/sharedCall";

/**
 * GET /api/embed/call/[id] — a call embedded in an internal page (RSS Phase 10b, 0405; Gong F9.14): the viewer must be
 * signed in and allowed to see the call. The call is opened through the VIEWER's own client (RLS: their company, the
 * reporting tree, a company phrase's hide), exactly as its page is; then the one shared reading (readSharedCall: lines
 * minus trims, the recording only when untrimmed). Switched off with share links (D11). Never cached or indexed.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: HEADERS });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "embed-call", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  if (!sharingEnabled()) return reply({ error: "Embedding calls is switched off until the recording-notice wording is settled.", off: true }, 403);
  const ctx = await resolveApiAuth(req);
  if (!ctx) return reply({ error: "Sign in to EloState to play this call." }, 401);
  const { id } = await params;
  if (!UUID.test(id)) return reply({ error: "This call isn't available to you." }, 404);
  const db = callerScopedDb(req) ?? (await createClient());
  let session: Awaited<ReturnType<typeof getSession>>;
  try {
    session = await getSession(id, db);
  } catch {
    return reply({ error: "Couldn't open the call. Try again." }, 503);
  }
  if (!session || session.companyId !== ctx.companyId) return reply({ error: "This call isn't available to you." }, 404);
  if (session.status === "active") return reply({ error: "This call is still live." }, 409);
  const read = await readSharedCall(createAdminClient(), ctx.companyId, id, null);
  if (!read.ok) return reply({ error: read.reason === "retry" ? "Couldn't open the call. Try again." : "This call isn't available to you." }, read.reason === "retry" ? 503 : 404);
  return reply({ ...read.value, openUrl: `/dashboard/remote-sales/calls/${id}` });
}
