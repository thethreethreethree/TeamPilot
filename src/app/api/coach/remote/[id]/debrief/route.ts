import { NextRequest, NextResponse } from "next/server";
import { callErasedResponse, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { getSession } from "@/lib/data/salesCoach";
import { isRemoteContext } from "@/lib/coach/sessionContext";
import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { treeAllowsRepChecked } from "@/lib/api/treeAccess";
import { hiddenFrom } from "@/lib/coach/remote/hidePhrases";
import { audioBaseIso } from "@/lib/coach/v5/segmentTiming";
import { loadLines } from "@/lib/coach/remote/followThrough";
import { meetingDebriefCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { debriefRunKey } from "@/lib/coach/remote/askRunKey";
import { DEBRIEF_FEEDBACK, DEBRIEF_SYSTEM, DEBRIEF_WRITTEN, debriefMessage, parseDebriefFeedback, type DebriefFeedback } from "@/lib/coach/remote/debrief";

/**
 * /api/coach/remote/:id/debrief — the Meeting Debrief (Action Mode edits, 2026-12-15).
 *
 *   GET  → { debrief: string | null, feedback: DebriefFeedback | null, at } the latest the rep wrote and the coach's answer
 *          to it. The call's rep and their managers only: the events are read with the service role, so this route is
 *          the gate (404 to anyone else, never confirming the call).
 *   POST { text } → the rep records their debrief FIRST (append-only), then the coach answers from the transcript and
 *          what they wrote (§3.3). Only the call's own rep may write it: a manager writing it would be the coach
 *          answering itself.
 *
 * Sales calls on phone or video only (isSalesCall): a meeting or huddle has no sales debrief.
 */
export const maxDuration = 60;

const Body = z.object({ text: z.string().trim().min(10, "Write a little more about how it went.").max(4000) });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ev = { kind: string; payload: unknown; created_at: string; id: string };

/** The latest debrief and the feedback written for THAT debrief (matched by its event id), newest first. */
async function readLatest(sessionId: string, companyId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("events")
    .select("id, kind, payload, created_at")
    .eq("company_id", companyId)
    .eq("subject", `sales_session:${sessionId}`)
    .in("kind", [DEBRIEF_WRITTEN, DEBRIEF_FEEDBACK])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(50);
  // A failed read is not "no debrief yet": the rep would write it again thinking it was lost.
  if (error) throw new Error(`debrief read failed: ${error.message}`);
  const rows = (data ?? []) as Ev[];
  const written = rows.find((r) => r.kind === DEBRIEF_WRITTEN);
  if (!written) return { debrief: null, feedback: null, at: null, writtenId: null };
  const fb = rows.find((r) => r.kind === DEBRIEF_FEEDBACK && (r.payload as { debrief_event_id?: unknown } | null)?.debrief_event_id === written.id);
  return {
    debrief: String((written.payload as { text?: unknown } | null)?.text ?? ""),
    feedback: ((fb?.payload as { feedback?: DebriefFeedback } | null)?.feedback ?? null) as DebriefFeedback | null,
    at: written.created_at,
    writtenId: written.id,
  };
}

async function open(req: NextRequest, id: string) {
  const ctx = await resolveApiAuth(req);
  if (!ctx) return { ok: false as const, res: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) };
  if (!UUID.test(id)) return { ok: false as const, res: NextResponse.json({ error: "Call not found." }, { status: 404 }) };
  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db); // the caller's own access: RLS decides whether they can open the call
  if (!session) return { ok: false as const, res: NextResponse.json({ error: "Call not found." }, { status: 404 }) };
  if (!isRemoteContext(session.context)) return { ok: false as const, res: NextResponse.json({ error: "The debrief is for phone and video calls." }, { status: 400 }) };
  if (!isSalesCall(session.sessionKind)) return { ok: false as const, res: NextResponse.json(NOT_A_SALES_CALL, { status: 409 }) };
  // The events below are read with the service role, which skips the hide-by-phrase RLS (0337): asked here, by the one
  // authority. A failed check refuses rather than show a hidden call's debrief.
  try {
    if ((await hiddenFrom(createAdminClient(), [id], ctx.userId)).has(id)) return { ok: false as const, res: NextResponse.json({ error: "Call not found." }, { status: 404 }) };
  } catch (e) {
    console.error(`[debrief] hidden check failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false as const, res: NextResponse.json({ error: "Couldn't open this call right now. Try again." }, { status: 503 }) };
  }
  return { ok: true as const, ctx, db, session };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const o = await open(req, id);
  if (!o.ok) return o.res;
  const { ctx, db, session } = o;
  const isOwner = session.agentId === ctx.userId;
  if (!isOwner) {
    const { data: me, error } = await db.from("profiles").select("role, sales_coach_role, company_id, status").eq("id", ctx.userId).maybeSingle();
    if (error) return NextResponse.json({ error: "Couldn't load the debrief. Try again." }, { status: 500 });
    const p = me as { role?: string | null; sales_coach_role?: string | null; company_id?: string | null; status?: string | null } | null;
    const manager = !!p && p.status !== "removed" && p.company_id === session.companyId && isSalesCoachManager({ role: p.role ?? null, sales_coach_role: p.sales_coach_role ?? null, company_id: p.company_id ?? null });
    // A manager reads a debrief only for a rep in their reporting tree (0273): the service-role read below skips it.
    if (!manager) return NextResponse.json({ error: "Call not found." }, { status: 404 });
    const inTree = await treeAllowsRepChecked(req, session.agentId);
    // A failed tree check is "try again", not "not yours".
    if (inTree === null) return NextResponse.json({ error: "Couldn't check your team right now. Try again." }, { status: 503 });
    if (!inTree) return NextResponse.json({ error: "Call not found." }, { status: 404 });
  }
  try {
    const { writtenId: _w, ...latest } = await readLatest(id, session.companyId);
    return NextResponse.json({ ...latest, isOwner });
  } catch (e) {
    console.error(`[debrief GET] ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the debrief. Try again." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-debrief", windowMs: 60_000, max: 8 });
  if (limited) return limited;
  const { id } = await params;
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const o = await open(req, id);
  if (!o.ok) return o.res;
  const { ctx, db, session } = o;
  if (session.agentId !== ctx.userId) return NextResponse.json({ error: "Only the rep on this call can write its debrief." }, { status: 403 });

  const loaded = await loadLines(db, id, audioBaseIso(session.startedAt, session.audioStartedAt ?? null) ?? session.startedAt);
  if (!loaded) return NextResponse.json({ error: "Couldn't read this call's transcript. Try again." }, { status: 500 });

  // One answer per debrief at a time (review round 49): the same words sent again while the coach is still answering them
  // found no feedback yet, saved nothing new and paid for a second answer. Held from the read of the earlier debrief, so
  // two sends of the same words neither save them twice nor pay twice; other words are another key.
  return withAiRunClaim({ key: debriefRunKey(ctx.userId, { sessionId: id, text: body.text }), companyId: session.companyId, maxDurationSeconds: maxDuration, label: "remote-debrief" }, async () => {
    const admin = createAdminClient();
    // A retry with the same words answers the debrief already on record, rather than appending it a second time.
    let latest: Awaited<ReturnType<typeof readLatest>>;
    try {
      latest = await readLatest(id, session.companyId);
    } catch (e) {
      console.error(`[debrief POST] ${e instanceof Error ? e.message : String(e)}`);
      return NextResponse.json({ error: "Couldn't check your earlier debrief. Try again." }, { status: 500 });
    }
    if (latest.debrief === body.text && latest.feedback) return NextResponse.json({ debrief: latest.debrief, feedback: latest.feedback, at: latest.at, isOwner: true });

    let writtenId = latest.debrief === body.text ? latest.writtenId : null;
    if (writtenId === null) {
      // The rep's words first, always (§3.3), and before the paid AI call: an unsaved debrief stops here.
      const { data: ev, error: wErr } = await admin
        .from("events")
        .insert({ company_id: session.companyId, actor: ctx.userId, kind: DEBRIEF_WRITTEN, subject: `sales_session:${id}`, payload: { text: body.text, transcript_version: loaded.version } })
        .select("id")
        .single();
      if (wErr || !ev) {
        if (isCallErasedRefusal(wErr)) return callErasedResponse();
        console.error(`[debrief POST] debrief insert failed session=${id}: ${wErr?.message ?? "no row"}`);
        return NextResponse.json({ error: "Couldn't save your debrief. Try again." }, { status: 500 });
      }
      writtenId = (ev as { id: string }).id;
    }
    const saved = { debrief: body.text, isOwner: true };
    if (loaded.lines.length < 2) {
      return NextResponse.json({ ...saved, feedback: null, error: "Your debrief is saved. This call has too little transcript for feedback." }, { status: 422 });
    }

    const transcript = loaded.lines.map((l) => l.text).join("\n");
    const r = await meetingDebriefCoach({
      companyId: session.companyId,
      systemPrompt: DEBRIEF_SYSTEM + CONVERSATION_IS_DATA,
      userMessage: debriefMessage(body.text, loaded.lines, session.clientLabel),
      sessionId: id,
    });
    if (r.suppressed) return NextResponse.json({ ...saved, feedback: null, error: "Your debrief is saved. AI feedback is off for your company right now." }, { status: 409 });
    const feedback = parseDebriefFeedback(r.text, transcript);
    if (!feedback) return NextResponse.json({ ...saved, feedback: null, error: "Your debrief is saved, but the feedback didn't come through. Try again." }, { status: 502 });

    const { error: fErr } = await admin
      .from("events")
      .insert({ company_id: session.companyId, actor: ctx.userId, kind: DEBRIEF_FEEDBACK, subject: `sales_session:${id}`, payload: { debrief_event_id: writtenId, feedback } });
    if (fErr) {
      if (isCallErasedRefusal(fErr)) return callErasedResponse();
      console.error(`[debrief POST] feedback insert failed session=${id}: ${fErr.message}`);
      return NextResponse.json({ ...saved, feedback: null, error: "Your debrief is saved, but the feedback couldn't be stored. Try again." }, { status: 500 });
    }
    return NextResponse.json({ ...saved, feedback, at: new Date().toISOString() });
  });
}
