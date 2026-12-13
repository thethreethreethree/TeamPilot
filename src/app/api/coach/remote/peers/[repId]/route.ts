import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { REMOTE_CONTEXTS } from "@/lib/coach/sessionContext";
import { NON_SALES_KINDS } from "@/lib/coach/v5/nonSalesSubjects";
import { objectionSummary, type ObjectionRow, type ReadRow } from "@/lib/coach/remote/objections";
import { objectionSplit } from "@/lib/coach/remote/objectionSplit";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";

/**
 * GET /api/coach/remote/peers/[repId] — a teammate's objection strengths for the Online Sales Leaderboard drill-in
 * (founder revision 2026-12-13: "click each rep and see their Objection section… so reps can learn from other reps";
 * ruling the same day: Online Sales only). Anyone in the company may ask about anyone in it.
 *
 * Counts and labels ONLY — what they struggle with and what they handle well, with rates — never a line, a moment or a
 * call id: their calls themselves reach a peer only as clips they approved (the Library's consent rule). Their
 * private calls and calls hidden from the viewer (rss_call_hidden_for, via hiddenFrom) are left out of the counts.
 * Service role, every read pinned to the caller's company; the rep must be in it (else 404, never "no objections").
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAYS = 90;
const CHUNK = 100;

export async function GET(req: NextRequest, { params }: { params: Promise<{ repId: string }> }) {
  const limited = rateLimit(req, { id: "remote-peer-read", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { repId } = await params;
  if (!UUID.test(repId)) return NextResponse.json({ error: "Unknown teammate." }, { status: 400 });
  const admin = createAdminClient();
  const fail = (what: string, msg: string) => {
    console.error(`[peers] ${what} read failed company=${ctx.companyId} rep=${repId}: ${msg}`);
    return NextResponse.json({ error: "Couldn't load this teammate." }, { status: 500 });
  };

  const { data: person, error: pErr } = await admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).eq("id", repId).maybeSingle();
  if (pErr) return fail("profile", pErr.message);
  if (!person) return NextResponse.json({ error: "Unknown teammate." }, { status: 404 });

  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const calls = await fetchAllPagedResult<{ id: string; started_at: string }>(
    (f, t) =>
      admin
        .from("coaching_sessions")
        .select("id, started_at")
        .eq("company_id", ctx.companyId)
        .eq("agent_id", repId)
        .in("context", [...REMOTE_CONTEXTS])
        .neq("status", "active")
        .not("session_kind", "in", `(${NON_SALES_KINDS.join(",")})`)
        .gte("started_at", since)
        .order("started_at", { ascending: false })
        .order("id")
        .range(f, t),
    { label: "peer calls", maxRows: 20_000 },
  );
  if (calls.error) return fail("calls", calls.error.message);
  let list = calls.data ?? [];
  try {
    const hidden = await hiddenFrom(admin, list.map((c) => String(c.id)), ctx.userId);
    list = list.filter((c) => !hidden.has(String(c.id)));
  } catch (e) {
    return fail("hidden", e instanceof Error ? e.message : String(e));
  }
  const ids = list.map((c) => String(c.id));
  const reads: ReadRow[] = [];
  const objections: ObjectionRow[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const [r, o] = await Promise.all([
      fetchAllPagedResult<ReadRow & { id: number }>((f, t) => admin.from("call_objection_reads").select("id, session_id, transcript_version, status").eq("company_id", ctx.companyId).in("session_id", chunk).order("id").range(f, t), { label: "peer objection reads" }),
      fetchAllPagedResult<ObjectionRow & { id: number }>((f, t) => admin.from("call_objections").select("id, session_id, rep_id, transcript_version, category, seq, handled").eq("company_id", ctx.companyId).in("session_id", chunk).order("id").range(f, t), { label: "peer objections" }),
    ]);
    if (r.error) return fail("reads", r.error.message);
    if (o.error) return fail("objections", o.error.message);
    reads.push(...(r.data ?? []));
    objections.push(...(o.data ?? []));
  }
  const summary = objectionSummary(reads, objections, new Map(list.map((c) => [String(c.id), c.started_at])));
  const { struggle, well } = objectionSplit(summary.types);
  const strip = (t: { type: string; label: string; raised: number; handled: number; rate: number | null }) => ({ type: t.type, label: t.label, raised: t.raised, handled: t.handled, rate: t.rate });
  return NextResponse.json({
    repId,
    name: (person.full_name as string | null) ?? "A teammate",
    days: DAYS,
    calls: list.length,
    callsRead: summary.callsRead,
    struggle: struggle.map(strip),
    well: well.map(strip),
  });
}
