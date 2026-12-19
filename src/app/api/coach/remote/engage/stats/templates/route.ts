import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";
import { templateStats, type EnrolAction, type Step } from "@/lib/coach/remote/engage/flows";

/**
 * GET /api/coach/remote/engage/stats/templates?days=30|90 — email templates by result (0553; Gong gap C-ENG-05).
 * Per template: emails sent from it (done email steps that carry it), the people they went to, and the people who
 * replied after it with no other email in between (flows.ts templateStats). Sends and replies are counted in the
 * window. Opens and clicks are not counted: EloState doesn't send the email (Engage E1).
 *
 * Read through the CALLER's client: 0377's policies show a rep their own deals' enrolments and a manager their tree's,
 * the same scope as the flow stats; 0466's show only templates the caller may see. A failed read is a 500, never zeros.
 * Before 0553 is applied the answer is { available: false } — said on screen, never an empty table.
 */
type Act = { id: number; enrolment_id: string; step_index: number; action: EnrolAction; template_id: string | null };

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-stats", windowMs: 60_000, max: 60 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const days = req.nextUrl.searchParams.get("days") === "90" ? 90 : 30;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const db = callerScopedDb(req) ?? (await createClient());
  try {
    // The enrolments a template was sent to in the window.
    let withTemplate: Array<{ id: number; enrolment_id: string }>;
    try {
      withTemplate = await fetchAllPaged<{ id: number; enrolment_id: string }>(
        (from, to) => db.from("engage_activities").select("id, enrolment_id").not("template_id", "is", null).gte("created_at", since).order("id").range(from, to),
        { label: "template sends", maxRows: 200_000 },
      );
    } catch (e) {
      const probe = await db.from("engage_activities").select("template_id").limit(1);
      if (isMissingColumnError(probe.error, "template_id")) return NextResponse.json({ available: false, days, templates: [] });
      throw e;
    }
    const enIds = [...new Set(withTemplate.map((a) => a.enrolment_id))];
    if (enIds.length === 0) return NextResponse.json({ available: true, days, templates: [] });

    // Their done steps and replies in the window, and each enrolment's flow (to tell an email step from a call).
    // Every id list is chunked (fetchAllPagedIn): one .in() past ~390 ids is refused by the gateway.
    const acts = await fetchAllPagedIn<Act>(
      enIds,
      (chunk, from, to) => db.from("engage_activities").select("id, enrolment_id, step_index, action, template_id").in("enrolment_id", chunk).in("action", ["complete_step", "replied"]).gte("created_at", since).order("id").range(from, to),
      { label: "template activities", maxRows: 200_000 },
    );
    const ens = await fetchAllPagedIn<{ id: string; flow_id: string }>(
      enIds,
      (chunk, from, to) => db.from("engage_enrolments").select("id, flow_id").in("id", chunk).order("id").range(from, to),
      { label: "template enrolments", maxRows: 50_000 },
    );
    const flowOf = new Map(ens.map((e) => [e.id, e.flow_id]));
    const flows = await fetchAllPagedIn<{ id: string; steps: Step[] | null }>(
      [...new Set(flowOf.values())],
      (chunk, from, to) => db.from("engage_flows").select("id, steps").in("id", chunk).order("id").range(from, to),
      { label: "template flows", maxRows: 10_000 },
    );
    const stepsOf = new Map(flows.map((f) => [f.id, f.steps ?? []]));
    const stats = templateStats(
      acts.map((a) => {
        const flow = flowOf.get(a.enrolment_id);
        const kind = flow ? stepsOf.get(flow)?.[a.step_index]?.kind : undefined;
        // A send is an email step by construction (the route refuses a template on anything else).
        return { id: Number(a.id), enrolmentId: a.enrolment_id, action: a.action, emailStep: kind === "email" || !!a.template_id, templateId: a.template_id };
      }),
    );

    // Names: each template's latest version the caller can see. One they can no longer see is named as such.
    const names = new Map<string, { name: string; removed: boolean }>();
    // Every version, newest first (a template keeps each edit as a row): the first seen per template_id wins.
    const versions = await fetchAllPagedIn<{ id: number; template_id: string; name: string; removed: boolean }>(
      stats.map((x) => x.templateId),
      (chunk, from, to) => db.from("email_templates").select("id, template_id, name, removed").in("template_id", chunk).order("id", { ascending: false }).range(from, to),
      { label: "template names", maxRows: 50_000 },
    );
    for (const t of [...versions].sort((a, b) => b.id - a.id)) if (!names.has(t.template_id)) names.set(t.template_id, { name: t.name, removed: t.removed });
    return NextResponse.json({
      available: true,
      days,
      templates: stats.map((s) => ({ ...s, name: names.get(s.templateId)?.name ?? null, removed: names.get(s.templateId)?.removed ?? false })),
    });
  } catch (e) {
    console.error(`[engage] template stats failed company=${ctx.companyId}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't load the template results." }, { status: 500 });
  }
}
