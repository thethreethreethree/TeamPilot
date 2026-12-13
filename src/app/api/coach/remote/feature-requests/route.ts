import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { groupRequests, type RequestRow } from "@/lib/coach/remote/featureRequests";

/**
 * GET /api/coach/remote/feature-requests?days=90|365 — the feature requests flagged on calls the caller can open (0488
 * RLS: the call's own access), grouped by their words (featureRequests.ts). A failed read is a 500, never an empty list.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-feature-requests", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const days = new URL(req.url).searchParams.get("days") === "365" ? 365 : 90;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  const r = await fetchAllPagedResult<{ id: number; session_id: string; seq: number; at_ms: number | null; title: string; actor_id: string; created_at: string }>(
    (from, to) => db.from("feature_requests").select("id, session_id, seq, at_ms, title, actor_id, created_at").gte("created_at", since).order("id").range(from, to),
    { label: "feature requests", maxRows: 20_000 },
  );
  if (r.error) {
    if (/PGRST205|42P01|feature_requests/.test(r.error.message) && /does not exist|schema cache|PGRST205|42P01/.test(r.error.message)) return NextResponse.json({ available: false });
    console.error(`[feature-requests] read failed company=${ctx.companyId}: ${r.error.message}`);
    return NextResponse.json({ error: "Couldn't load feature requests." }, { status: 500 });
  }
  const rows: RequestRow[] = (r.data ?? []).map((x) => ({ id: Number(x.id), sessionId: String(x.session_id), seq: Number(x.seq), atMs: x.at_ms === null ? null : Number(x.at_ms), title: String(x.title), actorId: String(x.actor_id), createdAt: String(x.created_at) }));
  return NextResponse.json({ available: true, days, ...groupRequests(rows) });
}
