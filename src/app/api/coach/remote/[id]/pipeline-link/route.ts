import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { listProspects } from "@/lib/coach/remote/prospects";
import { clampOffset } from "@/lib/coach/remote/macroMode";
import { localDayAt, suggestDeal, type DealSuggestion } from "@/lib/coach/remote/revenue/callDealMatch";

/**
 * GET /api/coach/remote/:id/pipeline-link — which prospect a phone/video call belongs to, and, for the call's own rep,
 * their open prospects to add it to (2026-11-23). Production had 0 calls linked: the only control lived in Macro Mode's
 * call view and could only create a NEW prospect. The writes reuse the existing routes — POST /prospects { name,
 * sessionId } (new) and POST /prospects/:pid { action: "link", sessionId } (existing; 0304 lets only the call's rep
 * link it). Read through the caller's client.
 *
 * C-PLAT-17: `suggested` — the open deal this call most likely belongs to and why (callDealMatch.ts: its client name
 * names the deal, or the deal's next call was booked for the call's day in the rep's zone, `?tz=` the browser's
 * getTimezoneOffset). Only a suggestion: the rep still adds the call.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-pipeline-link", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  if (!isRemoteContext(session.context)) return NextResponse.json({ remote: false });

  const { data: link, error: lErr } = await db.from("remote_prospect_calls").select("prospect_id").eq("session_id", id).maybeSingle();
  // A failed read is not "not in the pipeline": offering "add" for a linked call would invite a duplicate.
  if (lErr) {
    console.error(`[pipeline-link] link read failed session=${id}: ${lErr.message}`);
    return NextResponse.json({ error: "Couldn't check this call's pipeline." }, { status: 500 });
  }
  const isOwner = session.agentId === ctx.userId;
  // C-CI-14: the deal's stage, amount and close date too, so the call page says where the deal stands.
  let prospect: { id: string; name: string | null; status: string; stage: string | null; amount: number | null; closeDate: string | null } | null = null;
  if (link?.prospect_id) {
    const { data: pc, error } = await db.from("remote_prospects_current").select("id, name, status, stage_label, amount, close_date").eq("id", link.prospect_id).maybeSingle();
    if (error) return NextResponse.json({ error: "Couldn't check this call's pipeline." }, { status: 500 });
    if (pc) {
      const amount = pc.amount === null || pc.amount === undefined ? null : Number(pc.amount);
      prospect = { id: String(pc.id), name: (pc.name as string | null) ?? null, status: String(pc.status), stage: (pc.stage_label as string | null) ?? null, amount: Number.isFinite(amount) ? amount : null, closeDate: (pc.close_date as string | null) ?? null };
    }
  }
  let options: Array<{ id: string; name: string; organization: string | null }> = [];
  let suggested: DealSuggestion | null = null;
  if (!prospect && isOwner) {
    const mine = await listProspects(db, ctx.userId, { lite: true });
    if (mine === null) return NextResponse.json({ error: "Couldn't load your pipeline." }, { status: 500 });
    const open = mine.filter((p) => p.status === "open");
    options = open
      .map((p) => ({ id: p.id, name: p.name ?? "Unnamed prospect", organization: p.organization }))
      .sort((a, b) => a.name.localeCompare(b.name));
    suggested = suggestDeal({ label: session.clientLabel ?? null, day: localDayAt(session.startedAt, clampOffset(new URL(req.url).searchParams.get("tz"))) }, open);
  }
  return NextResponse.json({ remote: true, live: session.status === "active", isOwner, label: session.clientLabel ?? null, prospect, options, suggested });
}
