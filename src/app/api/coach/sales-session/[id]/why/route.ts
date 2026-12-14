import { isSalesCall, NOT_A_SALES_CALL } from "@/lib/coach/v5/salesOnly";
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
 */

const BodySchema = z.object({
  hypothesis: z.string().trim().min(3).max(2000),
});

const REP_KIND = "coach.session_why_recorded";
const SYS_KIND = "coach.session_why_generated";

async function readLatestWhy(sessionId: string) {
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
  const rep = rows.find((r) => r.kind === REP_KIND);
  const sys = rows.find((r) => r.kind === SYS_KIND);
  return {
    repHypothesis:
      (rep?.payload as { hypothesis?: string } | null)?.hypothesis ?? null,
    systemWhy: (sys?.payload as SessionWhy | null) ?? null,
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
    latest = await readLatestWhy(id);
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

  const admin = createAdminClient();

  // §3.3 — record the REP's own hypothesis first (append-only), always.
  // Review 2026-12-14: an unsaved hypothesis must stop here — before the billed AI call — not answer 200 with an
  // answer the next load cannot find.
  const { error: repErr } = await admin.from("events").insert({
    company_id: companyId,
    actor: auth.user.id,
    kind: REP_KIND,
    subject: `sales_session:${id}`,
    payload: { hypothesis: body.hypothesis },
  });
  if (repErr) {
    console.error("[why POST] hypothesis insert failed:", repErr.message);
    return NextResponse.json({ error: "Couldn't save your answer. Try again." }, { status: 500 });
  }

  // THEN the System's read, built on the rep's.
  const segments = await getSessionTranscript(id);
  const systemWhy = await generateSessionWhy({
    companyId,
    outcome: session.outcome,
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
      actor: auth.user.id,
      kind: SYS_KIND,
      subject: `sales_session:${id}`,
      payload: { ...systemWhy, outcome: session.outcome },
    });
    // Your answer is saved; only the System's read was not. Say so, rather than show a read that vanishes on reload.
    if (sysErr) {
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
}
