import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
import { callErasedResponse, isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { readBody } from "@/lib/api/validate";
import { rateLimit } from "@/lib/api/rateLimit";
import { getSession, getSessionTranscript } from "@/lib/data/salesCoach";
import { generateSessionWhy, type SessionWhy } from "@/lib/coach/v5/salesWhy";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { sessionWhyRunKey } from "@/lib/coach/paidRunKeys";

/**
 * /api/coach/sales-session/[id]/why  (Sessions Phase 3 — the WHY engine)
 *
 * §3.3 (guide-don't-overtake) is STRUCTURAL here: POST requires the rep's own
 * hypothesis; the System's read is generated only AFTER, and builds on it.
 * §3.2/§3.5 — gated on a recorded OUTCOME (no consequence -> no why). §3.1 —
 * the rep's why and the System's why are append-only EVENTS, not columns.
 *
 * GET  -> the latest recorded rep-why + System-why for this session (if any).
 * POST -> record the rep's hypothesis, generate + record the System's why.
 *
 * One run per call and outcome (sweep 2026-12-26): the POST holds a run claim, so a second press while the first is
 * still reading is a 409 `building`, never paid twice. Inside the claim, a coach's read already recorded for this
 * outcome is sent back as it is: no AI call and no second system-why event. GET says when that read was recorded
 * (`systemWhyAt`), so a page whose answer was lost can tell the read its press made.
 */

const BodySchema = z.object({
  hypothesis: z.string().trim().min(3).max(2000),
});

const REP_KIND = "coach.session_why_recorded";
const SYS_KIND = "coach.session_why_generated";

/**
 * The rep's read and the coach's read FOR THE CALL'S CURRENT OUTCOME (review 2026-12-15). Each coach read stores the
 * outcome it reasoned about; when the rep later corrects the outcome ("not interested" to "sold"), a read written for
 * the old one is not shown as the answer to the new one. Rep reads store their outcome from 2026-12-15 on; an older
 * one without it is taken as written for the current outcome (its outcome was never recorded, so it is kept).
 */
async function readLatestWhy(sessionId: string, outcome: string | null) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("events")
    .select("kind, payload, created_at")
    .eq("subject", `sales_session:${sessionId}`)
    .in("kind", [REP_KIND, SYS_KIND])
    .order("created_at", { ascending: false });
  // A failed read is not "no why yet" — the rep would think their answer was lost and write it again.
  if (error) throw new Error(`Failed to load the session why: ${error.message}`);
  const rows = data ?? [];
  const forThisOutcome = (r: { payload: unknown }, legacyCounts: boolean) => {
    const o = (r.payload as { outcome?: unknown } | null)?.outcome;
    return o === undefined || o === null ? legacyCounts : o === outcome;
  };
  const rep = rows.find((r) => r.kind === REP_KIND && forThisOutcome(r, true));
  const sys = rows.find((r) => r.kind === SYS_KIND && forThisOutcome(r, false));
  return {
    repHypothesis:
      (rep?.payload as { hypothesis?: string } | null)?.hypothesis ?? null,
    systemWhy: (sys?.payload as SessionWhy | null) ?? null,
    systemWhyAt: (sys?.created_at as string | undefined) ?? null,
  };
}

// LLM route: longer serverless budget than Vercel's short default (awaits an LLM call via a lib helper).
export const maxDuration = 60;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const session = await getSession(id); // RLS-scoped read = company access check
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // Owner-or-manager gate. getSession is RLS company-scoped (so a manager here is
  // necessarily same-company), but readLatestWhy below reads the why via the ADMIN
  // client (RLS-bypassing). Without this, ANY company member — including a peer rep —
  // could read another rep's private why hypothesis: more permissive than every
  // sibling Sessions read (/list: "Staff see their OWN sessions; managers see all
  // company", the A33 chokepoint) AND than this file's own POST, which owner-gates.
  // Mirror the subsystem: the owner always; otherwise only a manager. 404 (not 403)
  // to avoid confirming the session's existence to an unauthorized peer.
  if (session.agentId !== auth.user.id) {
    const { data: profileRow, error: profileRowErr } = await supabase
      .from("profiles")
      .select("role, sales_coach_role, company_id, status")
      .eq("id", auth.user.id)
      .maybeSingle();
    // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
    if (profileRowErr) throw new Error(`[coach/sales-session/[id]/why] caller profile read failed: ${profileRowErr.message}`);
    // A removed member reads as having no profile, so every gate below refuses them. These routes then use the
    // service role, which skips the 0458 removed-member guard in auth_company_id() (review 2026-12-14).
    const profile = (profileRow as { status?: string | null } | null)?.status === "removed" ? null : profileRow;
    const isManager = isSalesCoachManager({
      role: (profile?.role as string | null) ?? null,
      sales_coach_role: (profile?.sales_coach_role as string | null) ?? null,
      company_id: (profile?.company_id as string | null) ?? null,
    });
    if (!isManager) {
      return NextResponse.json(
        { error: "Session not found or not accessible." },
        { status: 404 }
      );
    }
  }
  // Read side of sales-only (2026-10-13): 6 sales reviews were stored on meetings and huddles before the write
  // guard. They stay in the log (append-only) but are not served: a meeting answers as if nothing is stored.
  if (!isSalesCall(session.sessionKind)) {
    return NextResponse.json({ outcome: session.outcome, repHypothesis: null, systemWhy: null });
  }
  let latest: Awaited<ReturnType<typeof readLatestWhy>>;
  try {
    latest = await readLatestWhy(id, session.outcome ?? null);
  } catch (e) {
    console.error("[why GET] read failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Couldn't load the why right now. Try again." }, { status: 500 });
  }
  return NextResponse.json({
    outcome: session.outcome,
    ...latest,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const limited = rateLimit(req, {
    id: "sales-session-why",
    windowMs: 60_000,
    max: 20,
  });
  if (limited) return limited;

  const { id } = await context.params;
  const body = await readBody(req, BodySchema);
  if (body instanceof NextResponse) return body;

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const companyId = (await getCurrentCompanyId()) ?? undefined;
  if (!companyId) {
    return NextResponse.json({ error: "No company context." }, { status: 403 });
  }

  const session = await getSession(id);
  if (!session) {
    return NextResponse.json(
      { error: "Session not found or not accessible." },
      { status: 404 }
    );
  }
  // Sales calls only (2026-10-09, salesOnly.ts): meetings and huddles have their own review; no sales engine runs.
  if (!isSalesCall(session.sessionKind)) return NextResponse.json(NOT_A_SALES_CALL, { status: 409 });
  // F2 (§3.3) — rep-first is the REP's own read. Only the session's agent may
  // record its why; a manager who can SEE the session cannot submit a why as
  // if it were the rep's (that would subvert the mechanism + pollute Phase 4).
  if (session.agentId !== auth.user.id) {
    return NextResponse.json(
      { error: "Only the rep who ran this session can record its why." },
      { status: 403 }
    );
  }
  // §3.2/§3.5 gate — no consequence recorded, no why to explain.
  if (!session.outcome) {
    return NextResponse.json(
      { error: "Record the outcome first — the why explains that result." },
      { status: 400 }
    );
  }

  const outcome = session.outcome;
  const userId = auth.user.id;
  return withAiRunClaim({ key: sessionWhyRunKey(id, outcome), companyId, maxDurationSeconds: maxDuration, label: "session-why" }, async () => {
    const admin = createAdminClient();

    // A retry of the coach's read re-sends the read already recorded for this outcome (review 2026-12-15). Appending
    // it again wrote a duplicate permanent event on every Try again; the same read is recorded once.
    let recorded: Awaited<ReturnType<typeof readLatestWhy>>;
    try {
      recorded = await readLatestWhy(id, outcome);
    } catch (e) {
      console.error("[why POST] read failed:", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: "Couldn't check your earlier answer. Try again." }, { status: 500 });
    }
    // The coach's read for this outcome is already on the record (sweep 2026-12-26): a second press, or one whose answer
    // was lost, gets it back with no AI call and no second system-why event.
    if (recorded.systemWhy) {
      return NextResponse.json({ repHypothesis: recorded.repHypothesis ?? body.hypothesis, systemWhy: recorded.systemWhy, systemWhyAt: recorded.systemWhyAt });
    }
    const alreadyRecorded = recorded.repHypothesis?.trim() === body.hypothesis;

    // §3.3 — record the REP's own hypothesis first (append-only), always.
    // Review 2026-12-14: an unsaved hypothesis must stop here — before the billed AI call — not answer 200 with an
    // answer the next load cannot find.
    const { error: repErr } = alreadyRecorded
      ? { error: null }
      : await admin.from("events").insert({
          company_id: companyId,
          actor: userId,
          kind: REP_KIND,
          subject: `sales_session:${id}`,
          // The outcome it explains, so a later correction of the outcome asks again (readLatestWhy).
          payload: { hypothesis: body.hypothesis, outcome },
        });
    if (repErr) {
      if (isCallErasedRefusal(repErr)) return callErasedResponse();
      console.error("[why POST] hypothesis insert failed:", repErr.message);
      return NextResponse.json({ error: "Couldn't save your answer. Try again." }, { status: 500 });
    }

    // THEN the System's read, built on the rep's.
    const segments = await getSessionTranscript(id);
    const systemWhy = await generateSessionWhy({
      companyId,
      outcome,
      repHypothesis: body.hypothesis,
      sessionTitle: session.clientLabel ?? undefined,
      context: session.context,
      segments,
    });

    // Store the System's why only when it has signal (§3.4 — no empty verdict
    // on the record). The rep's hypothesis is always kept regardless.
    // F5 (§3.5/§3.1) — snapshot the outcome AT GENERATION TIME into the event,
    // so Phase 4 pairs the why with the outcome it actually reasoned about,
    // even if the outcome is later corrected.
    if (systemWhy.hasSignal) {
      const { error: sysErr } = await admin.from("events").insert({
        company_id: companyId,
        actor: userId,
        kind: SYS_KIND,
        subject: `sales_session:${id}`,
        payload: { ...systemWhy, outcome },
      });
      // Your answer is saved; only the System's read was not. Say so, rather than show a read that vanishes on reload.
      if (sysErr) {
        if (isCallErasedRefusal(sysErr)) return callErasedResponse();
        console.error("[why POST] system why insert failed:", sysErr.message);
        return NextResponse.json(
          { error: "Your answer is saved, but the System's read couldn't be stored. Try again.", repHypothesis: body.hypothesis },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({
      repHypothesis: body.hypothesis,
      systemWhy,
    });
  });
}
