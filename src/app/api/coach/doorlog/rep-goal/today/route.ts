import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { readBody } from "@/lib/api/validate";
import { computeLocalSalesDate } from "@/lib/coach/doorlog/salesDay";

/**
 * A rep sets their OWN sales goal for today (2026-12-08; founder picker "Rep sets today only"; table 0455).
 *
 * POST { salesGoal: 1..100, tz } → { ok, localDate, salesGoal }. The day is worked out HERE from the rep's time zone,
 * the same way the day-target route does, so the goal lands on the day the door screen shows. Tomorrow the manager's
 * (or the derived) goal applies again; the manager's setting is never touched. Each choice is a new row (append-only);
 * the latest for the day wins (dayTargetData.ts).
 *
 * Caller-scoped (Bearer-safe for the phone), so the database's rule decides: a rep may insert only for themselves, in
 * their own company, for a day within one day of today.
 */
const Body = z.object({
  salesGoal: z.number().int().min(1).max(100),
  tz: z.string().min(1).max(64).optional(),
});

export async function POST(req: NextRequest) {
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const sb = callerScopedDb(req) ?? (await createClient());
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { data: prof, error: profErr } = await sb.from("profiles").select("company_id").eq("id", auth.user.id).maybeSingle();
  // A failed read is not a missing profile (review 2026-12-14): it answered as no company or no role.
  if (profErr) throw new Error(`[coach/doorlog/rep-goal/today] caller profile read failed: ${profErr.message}`);
  const companyId = (prof?.company_id as string | null) ?? null;
  if (!companyId) return NextResponse.json({ error: "No company." }, { status: 400 });

  let localDate: string;
  try {
    localDate = computeLocalSalesDate(new Date(), body.tz || "UTC");
  } catch {
    return NextResponse.json({ error: "Unknown time zone." }, { status: 400 });
  }

  const { error } = await sb.from("rep_day_goal_choices").insert({
    rep_id: auth.user.id,
    company_id: companyId,
    local_date: localDate,
    sales_goal: body.salesGoal,
  });
  if (error) {
    if (/rep_day_goal_choices/.test(error.message ?? "") && /does not exist|schema cache/.test(error.message ?? "")) {
      return NextResponse.json({ error: "Setting your own goal isn't available yet — the update is still rolling out.", unavailable: true }, { status: 503 });
    }
    console.error("[doorlog/rep-goal/today] insert failed:", error.message);
    return NextResponse.json({ error: "Couldn't save your goal. Try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, localDate, salesGoal: body.salesGoal });
}
