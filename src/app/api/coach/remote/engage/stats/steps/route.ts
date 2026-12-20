import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { STEP_MEASURES, stepStats, type EnrolAction, type Step } from "@/lib/coach/remote/engage/flows";

/**
 * GET /api/coach/remote/engage/stats/steps?flowId=&days=30|90 — one flow, step by step (RSS Phase 20c; Gong F26.9).
 * Per step: done, skipped, calls with an outcome and the connect rate, meetings, replies, opt-outs — counting activities
 * in the window — and, for each count, the people behind it (each once, up to 200), with their deal.
 *
 * Everything is read through the CALLER's client: 0377's policies show a rep their own deals' enrolments and a manager
 * their tree's, so the counts and the people are only what the caller may see — the same scope as the flow row it opens
 * from (engage/stats). A failed read is a 500, never zeros.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-stats", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const flowId = req.nextUrl.searchParams.get("flowId") ?? "";
  if (!UUID.test(flowId)) return NextResponse.json({ error: "Which flow?" }, { status: 400 });
  const days = req.nextUrl.searchParams.get("days") === "90" ? 90 : 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    const { data: flow, error: fErr } = await db.from("engage_flows").select("id, name, steps").eq("id", flowId).maybeSingle();
    if (fErr) throw new Error(fErr.message);
    if (!flow) return NextResponse.json({ error: "Flow not found." }, { status: 404 });
    // This flow's activity in the window, joined to its enrolment (review 2026-12-20): reading every enrolment the flow ever
    // had first stopped the page with a 500 once one flow passed 50,000 people.
    const rows = await fetchAllPaged<{ id: number; enrolment_id: string; step_index: number; action: EnrolAction; outcome: string | null }>(
      (from, to) => db.from("engage_activities").select("id, enrolment_id, step_index, action, outcome, engage_enrolments!inner(flow_id)").eq("engage_enrolments.flow_id", flowId).gte("created_at", since).order("id").range(from, to),
      { label: "flow activities", maxRows: 200_000 },
    );
    const acts = rows.map((a) => ({ enrolmentId: a.enrolment_id, stepIndex: a.step_index, action: a.action, outcome: a.outcome }));
    const stats = stepStats((flow.steps ?? []) as Step[], acts);

    // Names for the people listed (only those): the contact and the deal, through the caller's own access.
    const listed = [...new Set(stats.flatMap((s) => STEP_MEASURES.flatMap((m) => s.people[m].ids)))];
    const enrolments = await fetchAllPagedIn<{ id: string; prospect_id: string; contact_id: string }>(
      listed,
      (chunk, from, to) => db.from("engage_enrolments").select("id, prospect_id, contact_id").in("id", chunk).order("id").range(from, to),
      { label: "flow enrolments", chunkSize: 150 },
    );
    const en = new Map(enrolments.map((e) => [e.id, e]));
    const contactIds = [...new Set([...en.values()].map((e) => e.contact_id))];
    const dealIds = [...new Set([...en.values()].map((e) => e.prospect_id))];
    const contacts = new Map<string, string | null>();
    const deals = new Map<string, string | null>();
    for (let i = 0; i < contactIds.length; i += 150) {
      const { data, error } = await db.from("contacts_current").select("id, name").in("id", contactIds.slice(i, i + 150));
      if (error) throw new Error(error.message);
      for (const c of (data ?? []) as Array<{ id: string; name: string | null }>) contacts.set(c.id, c.name);
    }
    for (let i = 0; i < dealIds.length; i += 150) {
      const { data, error } = await db.from("remote_prospects_current").select("id, name").in("id", dealIds.slice(i, i + 150));
      if (error) throw new Error(error.message);
      for (const d of (data ?? []) as Array<{ id: string; name: string | null }>) deals.set(d.id, d.name);
    }
    const person = (id: string) => {
      const e = en.get(id);
      // An activity the caller can read always has a readable enrolment (0377's policy); a gap is a failed read, a 500.
      if (!e) throw new Error(`enrolment ${id} not returned`);
      return { enrolmentId: id, contactName: contacts.get(e.contact_id) ?? null, prospectId: e.prospect_id, dealName: deals.get(e.prospect_id) ?? null };
    };
    return NextResponse.json({
      days,
      flow: { id: flow.id, name: flow.name },
      steps: stats.map((s) => ({
        ...s,
        people: Object.fromEntries(STEP_MEASURES.map((m) => [m, { people: s.people[m].ids.filter((id) => en.has(id)).map(person), more: s.people[m].more }])),
      })),
    });
  } catch (e) {
    console.error(`[engage-step-stats] read failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load this flow's steps." }, { status: 500 });
  }
}
