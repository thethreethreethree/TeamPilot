import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseEnabled } from "@/lib/supabase/config";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { toCsv } from "@/lib/export/toCsv";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";

/**
 * GET /api/export/[entity]?format=csv|json
 *
 * Supported entities: tasks, problems, resolutions, signals, events, dialogues
 *
 * Live mode only — we don't export demo fixtures. Customers asking for export
 * want their own data.
 *
 * Returns a downloadable file with Content-Disposition: attachment so the
 * browser saves it directly rather than trying to render it.
 */

const SUPPORTED = new Set([
  "tasks",
  "problems",
  "resolutions",
  "signals",
  "events",
  "dialogues",
]);

/**
 * What each entity exports: its columns and its order (newest first, then id, so pages never repeat or skip a row).
 * Every row is read, page by page (review 2026-12-13): a plain select stopped at PostgREST's 1,000 rows, and so did
 * a 10,000-row limit, so a long-running company's export was silently cut short. A failed read is a 500, never
 * an empty file that reads as "no data".
 */
type Spec = { table: string; cols: string; by: string; notDeleted?: boolean };
const SPECS: Record<string, Spec> = {
  tasks: { table: "tasks", cols: "id, title, description, department, assignee, status, priority, ai_priority_score, impact_level, blocker_reason, due_date, created_at", by: "created_at", notDeleted: true },
  problems: { table: "problems", cols: "id, kind, title, diagnosis, status, surfaced_at, resolved_at, dismissed_at, dismissal_reason, created_at", by: "created_at" },
  resolutions: { table: "resolutions", cols: "id, problem_id, action_taken, reasoning, expected_outcome, observed_outcome, durability, decided_at, reviewed_at", by: "decided_at" },
  signals: { table: "signals", cols: "id, kind, source, payload, observed_at, created_at", by: "observed_at" },
  events: { table: "events", cols: "id, kind, subject, actor, payload, occurred_at, created_at", by: "occurred_at" },
  dialogues: { table: "decision_dialogues", cols: "id, decision_id, situation, user_diagnosis, user_proposal, system_engagement, system_added_perspective, system_suggestion_action, system_suggestion_why, system_comparison, chosen_path, chosen_note, decided_at, created_at", by: "created_at" },
};

async function readAll(supabase: Awaited<ReturnType<typeof createClient>>, companyId: string, spec: Spec) {
  return fetchAllPagedResult<Record<string, unknown>>(
    (from, to) => {
      let q = supabase.from(spec.table).select(spec.cols).eq("company_id", companyId);
      if (spec.notDeleted) q = q.is("deleted_at", null);
      return q.order(spec.by, { ascending: false }).order("id", { ascending: false }).range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>;
    },
    { label: `export ${spec.table}` },
  );
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ entity: string }> }
) {
  const { entity } = await ctx.params;
  if (!SUPPORTED.has(entity)) {
    return NextResponse.json(
      {
        error: `Unknown entity '${entity}'. Supported: ${[...SUPPORTED].join(", ")}`,
      },
      { status: 400 }
    );
  }

  if (!supabaseEnabled) {
    return NextResponse.json(
      {
        error:
          "Export requires live mode. Demo fixtures are not exported — exports are for your data.",
      },
      { status: 400 }
    );
  }

  const companyId = await getCurrentCompanyId();
  if (!companyId) {
    return NextResponse.json(
      { error: "Not authenticated or no company." },
      { status: 401 }
    );
  }

  const format = (req.nextUrl.searchParams.get("format") ?? "csv").toLowerCase();
  if (format !== "csv" && format !== "json") {
    return NextResponse.json(
      { error: "format must be 'csv' or 'json'" },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data, error } = await readAll(supabase, companyId, SPECS[entity]!);
  if (error) {
    console.error(`[export] ${entity} failed company=${companyId}: ${error.message}`);
    return NextResponse.json({ error: `Couldn't export your ${entity}. Nothing was downloaded; try again.` }, { status: 500 });
  }
  const rows = data ?? [];

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `elostate-${entity}-${stamp}.${format}`; // the product name a customer sees (was the old "execos")

  if (format === "json") {
    const body = JSON.stringify(
      {
        entity,
        exportedAt: new Date().toISOString(),
        count: rows.length,
        rows,
      },
      null,
      2
    );
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  }

  const csv = toCsv(rows);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
