import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import {
  ProblemCreateSchema,
  ProblemLinkSchema,
  ProblemPatchSchema,
} from "@/lib/api/validate";
import { validationMessage } from "@/lib/api/validationMessage";
import { readJsonObject } from "@/lib/api/readJsonObject";

// Each failure carries its own status (2026-10-01): not signed in is a 401, a missing database a 503, an
// unfinished onboarding a 400. All three used to answer 400, so "not signed in" read as a bad request.
async function getCtx() {
  if (!supabaseEnabled) return { error: "Live mode required.", status: 503 as const };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Not authenticated", status: 401 as const };
  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("company_id")
    .eq("id", auth.user.id)
    .maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profileErr) throw new Error(`[problems] caller profile read failed: ${profileErr.message}`);
  if (!profile?.company_id) return { error: "Complete onboarding first.", status: 400 as const };
  return { supabase, companyId: profile.company_id };
}

/**
 * POST /api/problems — create a draft problem hypothesis.
 * Body: { kind, title, diagnosis?, signalIds?: string[] }
 *
 * Draft problems do NOT pass the Understanding Gate yet — they are a notepad for
 * a hypothesis being assembled. Linking signals + writing the diagnosis is the
 * work that earns the right to surface. When the user later updates status to
 * 'surfaceable' or 'surfaced', the DB trigger evaluates the gate; failure there
 * is the structural protection §3.2 demands.
 */
export async function POST(req: NextRequest) {
  const ctx = await getCtx();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  // Validate against the shared schema: bounds signalIds (was unbounded — a
  // 100k-element array became one oversized insert) and requires each to be a
  // uuid up front, instead of letting the FK reject non-uuids only AFTER the
  // payload was assembled. Strings are length-capped too.
  const parsed = ProblemCreateSchema.safeParse(await readJsonObject(req).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: validationMessage(parsed.error.issues) },
      { status: 400 }
    );
  }
  const { kind, title, diagnosis, signalIds } = parsed.data;

  const { data, error } = await ctx.supabase
    .from("problems")
    .insert({
      company_id: ctx.companyId,
      kind,
      title,
      diagnosis: diagnosis ?? null,
      status: "draft",
    })
    .select("id")
    .single();

  if (error) {
    console.error("[problems POST] failed to create problem:", error);
    return NextResponse.json({ error: "Couldn't create the problem." }, { status: 500 });
  }

  if (Array.isArray(signalIds) && signalIds.length > 0) {
    // Deduped (review 2026-12-14): a repeated id hit the primary key and failed the whole link.
    const links = [...new Set(signalIds as string[])].map((sid: string) => ({
      problem_id: data.id,
      signal_id: sid,
      weight: 1.0,
    }));
    const { error: linkErr } = await ctx.supabase
      .from("problem_signals")
      .insert(links);
    if (linkErr) {
      console.error("[problems POST] failed to link signals:", linkErr);
      // Problems are append-only (0108), so the draft stays. Say so, with its id, so a retry doesn't make another one.
      return NextResponse.json(
        { error: "The problem was saved as a draft, but its signals couldn't be linked. Open it from Problems instead of creating it again.", problemId: data.id },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ problemId: data.id });
}

/**
 * PATCH /api/problems — update title/diagnosis OR transition status.
 * If status is provided, the DB trigger enforces the Understanding Gate. The
 * application does not bypass this — a 500 from this endpoint with the trigger
 * exception message is the gate refusing to admit the change. That's the correct
 * behavior.
 */
export async function PATCH(req: NextRequest) {
  const ctx = await getCtx();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  const parsed = ProblemPatchSchema.safeParse(await readJsonObject(req).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: validationMessage(parsed.error.issues) },
      { status: 400 }
    );
  }
  const { id, title, diagnosis, status, dismissalReason } = parsed.data;

  const patch: Record<string, unknown> = {};
  if (typeof title === "string") patch.title = title;
  if (typeof diagnosis === "string") patch.diagnosis = diagnosis;
  if (typeof status === "string") patch.status = status;
  if (status === "dismissed" && typeof dismissalReason === "string") {
    patch.dismissal_reason = dismissalReason;
    patch.dismissed_at = new Date().toISOString();
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "no fields to update" }, { status: 400 });
  }

  // Per TT.md A21 audit (2026-06-18) HIGH finding — until this fix, the
  // route returned { ok: true } even when zero rows were updated. RLS
  // silently dropping a cross-tenant problem-id (or a deleted problem)
  // was indistinguishable from success. Honest fix: select() the
  // updated row(s) and verify count > 0; otherwise 404.
  const { data: updated, error } = await ctx.supabase
    .from("problems")
    .update(patch)
    .eq("id", id)
    .select("id");

  if (error) {
    // The Understanding-Gate refusal is a CONTROLLED domain message from the DB trigger — surface it (422)
    // so the UI can explain the hold. Any OTHER error is a raw DB error: log it, return a generic 500 (CWE-209).
    const isGateHold = /Understanding Gate/i.test(error.message);
    if (isGateHold) {
      return NextResponse.json({ error: error.message, gateHold: true }, { status: 422 });
    }
    console.error("[problems PATCH] failed to update problem:", error);
    return NextResponse.json({ error: "Couldn't update the problem." }, { status: 500 });
  }
  if (!updated || updated.length === 0) {
    return NextResponse.json(
      {
        error:
          "Problem not found, or you don't have permission to modify it.",
      },
      { status: 404 }
    );
  }
  return NextResponse.json({ ok: true });
}

/**
 * POST /api/problems/[id]/signals — link signal_ids to a problem.
 * (Implemented here as a body action for simplicity; could be a sub-route.)
 */
export async function PUT(req: NextRequest) {
  const ctx = await getCtx();
  if ("error" in ctx) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  const parsed = ProblemLinkSchema.safeParse(await readJsonObject(req).catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: validationMessage(parsed.error.issues) },
      { status: 400 }
    );
  }
  const { id, signalIds } = parsed.data;

  const links = signalIds.map((sid: string) => ({
    problem_id: id,
    signal_id: sid,
    weight: 1.0,
  }));
  const { error } = await ctx.supabase.from("problem_signals").insert(links);
  if (error) {
    console.error("[problems PUT] failed to link signals:", error);
    return NextResponse.json({ error: "Couldn't link signals to the problem." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
