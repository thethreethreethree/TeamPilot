import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import type { EnrolAction, Step } from "@/lib/coach/remote/engage/flows";
import { MIN_SENT, winningEmails } from "@/lib/coach/remote/engage/winningEmails";

/**
 * GET /api/coach/remote/engage/winning-emails — the team's flow emails that drew replies and went on to won deals, over
 * the last DAYS days (gap C-ENG-48; the rule is winningEmails.ts). Everything is read as the caller (0377's RLS: their
 * own deals, a manager's tree), so a rep's ranking rests only on enrolments they can see. A failed read is a 500.
 */
const DAYS = 365;
const CHUNK = 150;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-winning-emails", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  try {
    const acts = await fetchAllPaged<{ id: number; enrolment_id: string; step_index: number; action: EnrolAction; created_at: string }>(
      (from, to) => db.from("engage_activities").select("id, enrolment_id, step_index, action, created_at").in("action", ["complete_step", "replied"]).gte("created_at", since).order("id").range(from, to),
      { label: "activities", maxRows: 200_000 },
    );
    // Only the enrolments those sends and replies belong to (review 2026-12-20): reading every enrolment ever made stopped
    // the page with a 500 once a company passed 50,000.
    const enrolments = await fetchAllPagedIn<{ id: string; flow_id: string; prospect_id: string }>(
      [...new Set(acts.map((a) => a.enrolment_id))],
      (chunk, from, to) => db.from("engage_enrolments").select("id, flow_id, prospect_id").in("id", chunk).order("id").range(from, to),
      { label: "enrolments", chunkSize: CHUNK },
    );
    const flowIds = [...new Set(enrolments.map((e) => e.flow_id))];
    const flows: Array<{ id: string; name: string; steps: Step[] }> = [];
    for (let i = 0; i < flowIds.length; i += CHUNK) {
      const { data, error } = await db.from("engage_flows").select("id, name, steps").in("id", flowIds.slice(i, i + CHUNK));
      if (error) throw new Error(error.message);
      flows.push(...((data ?? []) as typeof flows));
    }
    const dealIds = [...new Set(enrolments.map((e) => e.prospect_id))];
    const won = new Set<string>();
    for (let i = 0; i < dealIds.length; i += CHUNK) {
      const { data, error } = await db.from("remote_prospects_current").select("id").eq("status", "won").in("id", dealIds.slice(i, i + CHUNK));
      if (error) throw new Error(error.message);
      for (const d of (data ?? []) as Array<{ id: string }>) won.add(String(d.id));
    }
    const r = winningEmails(
      flows,
      enrolments.map((e) => ({ id: e.id, flowId: e.flow_id, prospectId: e.prospect_id })),
      acts.map((a) => ({ enrolmentId: a.enrolment_id, stepIndex: a.step_index, action: a.action, at: a.created_at })),
      won,
    );
    return NextResponse.json({ ...r, days: DAYS, minSent: MIN_SENT });
  } catch (e) {
    console.error(`[engage-winning-emails] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't read which emails worked." }, { status: 500 });
  }
}
