import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * §1.6 — Close the Loop.
 *
 * Persists the chosen resolution by calling the SQL close_problem() function.
 * That function is atomic: insert resolution + mark problem resolved + emit
 * problem.resolved event. Either all three happen or none do.
 */
export async function POST(req: NextRequest) {
  if (!supabaseEnabled) {
    return NextResponse.json(
      {
        error:
          "Demo mode — close-the-loop requires a live Supabase project (it writes to resolutions + events).",
      },
      { status: 400 }
    );
  }

  // Auth gate (audit 2026-07-31): close was the lone diagnosis MUTATION route with no
  // app-layer auth — its three siblings (outside-view, ripple-trace, task-overrun-sweep) all
  // gate. It relied entirely on close_problem() being SECURITY INVOKER + problems-RLS to fail
  // closed for anon / cross-tenant callers. That holds today (INVOKER → the `select company_id
  // from problems` is RLS-filtered → null → it raises + writes nothing), but it is the
  // "RLS-only mutation route = latent tenant gap" class: one createAdminClient() refactor — or a
  // close_problem→SECURITY DEFINER change, which its finance-fn siblings already are — from anon
  // injection into the append-only resolutions+events chain (§3.1). The real caller is the
  // authenticated dashboard (dashboard/diagnose), so this gate is a no-op for it.
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getUser();
  if (!authData?.user) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }

  try {
    const { problemId, action, reasoning, expectedOutcome } = await readJsonObject(req);

    if (typeof problemId !== "string") {
      return NextResponse.json({ error: "problemId is required" }, { status: 400 });
    }
    if (typeof action !== "string" || !action.trim()) {
      return NextResponse.json({ error: "action is required" }, { status: 400 });
    }
    if (typeof reasoning !== "string" || reasoning.trim().length < 40) {
      return NextResponse.json(
        {
          error:
            "Reasoning of ≥40 chars is required. A resolution without a stated WHY is incomplete (Rule 2).",
        },
        { status: 400 }
      );
    }

    // A problem already resolved is not closed again (review 2026-12-14): close_problem appends a second resolution
    // and a second problem.resolved event, which inflates resolution counts (§3.5). The SQL function has no such check
    // yet; this catches a retried request or a direct call.
    const { data: prob, error: probErr } = await supabase
      .from("problems")
      .select("status")
      .eq("id", problemId)
      .maybeSingle();
    if (probErr) {
      console.error("[diagnosis/close] problem read failed:", probErr);
      return NextResponse.json({ error: "Couldn't close the diagnosis." }, { status: 500 });
    }
    if (!prob) return NextResponse.json({ error: "That diagnosis wasn't found." }, { status: 404 });
    if (prob.status === "resolved") {
      return NextResponse.json({ error: "This diagnosis is already closed." }, { status: 409 });
    }

    const { data, error } = await supabase.rpc("close_problem", {
      p_problem_id: problemId,
      p_action_taken: action,
      p_reasoning: reasoning,
      p_expected_outcome: expectedOutcome ?? null,
    });
    // 0532: a close that lost a race to another raises P0409 (already resolved).
    if (error && (error as { code?: string }).code === "P0409") {
      return NextResponse.json({ error: "This diagnosis is already closed." }, { status: 409 });
    }
    if (error) {
      console.error("[diagnosis/close] failed to close diagnosis:", error);
      return NextResponse.json({ error: "Couldn't close the diagnosis." }, { status: 500 });
    }
    return NextResponse.json({ resolutionId: data });
  } catch (err) {
    // Don't leak a raw exception message to the client (CWE-209) — log server-side, return generic.
    console.error("[diagnosis/close] unexpected error:", err);
    return NextResponse.json({ error: "Couldn't close the diagnosis." }, { status: 500 });
  }
}
