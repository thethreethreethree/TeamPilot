import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteRateLimitHit, rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { readIn } from "@/lib/supabase/paginate";

/**
 * GET /api/coach/remote/:id/live-listens — who started listening to this call while it was live, and when (review
 * round 64; live_listens, 0609). The call's rep sees every one, a manager who may see the rep sees them too, and anyone
 * else sees only their own: the rows come through the caller's own RLS read. Names are read for those rows only, pinned
 * to the call's company. A failed read is a 503, never an empty list: "nobody listened" must not stand in for "couldn't
 * check".
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // A coarse limit by address first, so a signed-out flood doesn't reach the sign-in check unbounded (cross-exam
  // round 70). Only refused sign-ins count toward it (cross-exam round 71): counting signed-in polls too put an office
  // of 21 people on one address over it. The per-person limit follows the sign-in.
  const addr = { id: "remote-live-listens-addr", windowMs: 60_000, max: 240 };
  const flood = rateLimit(req, { ...addr, peek: true });
  if (flood) return flood;
  const ctx = await resolveApiAuth(req);
  if (!ctx) {
    noteRateLimitHit(req, addr);
    return NextResponse.json({ error: "Your sign-in has ended. Sign in again." }, { status: 401 });
  }
  // Per person, not per address (supervisor round 69): an office of reps on one address polling their own live calls
  // shared one bucket and were told their checks failed.
  const limited = rateLimit(req, { id: `remote-live-listens:${ctx.userId}`, windowMs: 60_000, max: 20, perCaller: true });
  if (limited) return limited;
  const { id } = await params;
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session || !isRemoteContext(session.context)) {
    return NextResponse.json({ error: "Call not found or not accessible." }, { status: 404 });
  }
  const { data, error } = await db
    .from("live_listens")
    .select("id, listener_id, started_at")
    .eq("company_id", session.companyId)
    .eq("session_id", id)
    .order("started_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(200);
  if (error) {
    console.error(`[live-listens] read failed session=${id}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't check who listened to this call live." }, { status: 503 });
  }
  const rows = (data ?? []) as Array<{ id: number; listener_id: string | null; started_at: string }>;
  const ids = [...new Set(rows.map((r) => r.listener_id).filter((x): x is string => !!x))];
  const names = new Map<string, string>();
  if (ids.length) {
    const admin = createAdminClient();
    const { data: people, error: pErr } = await readIn<{ id: string; full_name: string | null }>(
      ids,
      (chunk) => admin.from("profiles").select("id, full_name").eq("company_id", session.companyId).in("id", chunk).order("id").limit(chunk.length),
      { cap: ids.length },
    );
    if (pErr) {
      console.error(`[live-listens] names read failed session=${id}: ${pErr.message}`);
      return NextResponse.json({ error: "Couldn't check who listened to this call live." }, { status: 503 });
    }
    for (const p of people) names.set(p.id, p.full_name?.trim() || "A teammate");
  }
  return NextResponse.json(
    {
      listens: rows.map((r) => ({
        at: r.started_at,
        you: r.listener_id === ctx.userId,
        name: r.listener_id ? names.get(r.listener_id) ?? "A former teammate" : "A former teammate",
      })),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
