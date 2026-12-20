import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
import { fetchAllPaged, fetchAllPagedIn } from "@/lib/supabase/paginate";
import { checkSteps, FlowError, STEP_COPIES, type Step } from "@/lib/coach/remote/engage/flows";

/**
 * /api/coach/remote/engage/flows — Engage flows (plan E1, 0377; Gong M24).
 *   GET → { flows } — the live flows you can use: the company's, your own, and those shared with you (0436).
 *   POST { name, isCompany, steps } → a new flow (company flows: admins and Sales Coach managers, by 0377's policy).
 *   POST { retire: flowId } → retire it (the one change a flow allows; enrolments already in it keep running).
 *   POST { share: flowId, userId, shared } → share your own personal flow with a teammate, or stop (0436, Gong F24.6).
 * GET also says who owns each flow and, for your own personal flows, who you've shared them with.
 */
const StepZ = z.object({
  kind: z.enum(["email", "call", "task", "linkedin"]),
  delay: z.object({ amount: z.number().int().min(0), unit: z.enum(["hours", "business_days"]) }),
  title: z.string().trim().min(1).max(120),
  body: z.string().max(4000).optional(),
  copy: z.enum(STEP_COPIES).optional(),
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Body = z.union([
  z.object({ name: z.string().trim().min(1).max(80), isCompany: z.boolean(), steps: z.array(StepZ).min(1).max(15) }),
  z.object({ retire: z.string().uuid() }),
  z.object({ share: z.string().uuid(), userId: z.string().uuid(), shared: z.boolean() }),
]);

const MAX_OWN_FLOWS = 500;
const MAX_COMPANY_FLOWS = 1_000;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-flows-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  // The flows you can USE: company flows, your own, and those shared with you now (0436). RLS also lets you READ a flow
  // you can see an enrolment in (0437), so its steps load — those aren't offered here.
  // Every usable flow, paged (review 2026-12-14): a 200 cap dropped the oldest company flows from the picker without a
  // word, and up to 500 shared ids inside one .or(id.in.(...)) broke the request URL past about 400. Company and own flows
  // are one paged read; flows shared with you are read by id in slices.
  type FlowRow = { id: string; name: string; is_company: boolean; steps: Step[]; owner_id: string; created_at: string };
  const fail = (what: string, message: string) => {
    console.error(`[engage-flows] ${what} read failed company=${ctx.companyId}: ${message}`);
    return NextResponse.json({ error: "Couldn't load your flows." }, { status: 500 });
  };
  let sharedIds: string[];
  let own: FlowRow[];
  try {
    const mineShared = await fetchAllPaged<{ flow_id: string }>(
      (f, t) => db.from("engage_flow_shares_current").select("flow_id").eq("user_id", ctx.userId).eq("shared", true).order("flow_id").range(f, t),
      { label: "shared-with-me", maxRows: 20_000 },
    );
    sharedIds = mineShared.map((r) => String(r.flow_id)).filter((id) => UUID.test(id));
    own = await fetchAllPaged<FlowRow>(
      (f, t) => db.from("engage_flows").select("id, name, is_company, steps, owner_id, created_at").is("retired_at", null).or(`is_company.eq.true,owner_id.eq.${ctx.userId}`).order("created_at", { ascending: false }).order("id", { ascending: false }).range(f, t),
      { label: "usable flows", maxRows: 20_000 },
    );
  } catch (e) {
    return fail("flows", e instanceof Error ? e.message : String(e));
  }
  const have = new Set(own.map((f) => String(f.id)));
  const missing = [...new Set(sharedIds)].filter((id) => !have.has(id));
  let shared: FlowRow[] = [];
  try {
    shared = missing.length
      ? await fetchAllPagedIn<FlowRow>(missing, (chunk, f, t) => db.from("engage_flows").select("id, name, is_company, steps, owner_id, created_at").is("retired_at", null).in("id", chunk).order("id").range(f, t), { label: "shared flows" })
      : [];
  } catch (e) {
    return fail("shared flows", e instanceof Error ? e.message : String(e));
  }
  const rows = [...own, ...shared].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : String(b.id).localeCompare(String(a.id))));
  // 0436: who each of your personal flows is shared with now (the latest row per flow × teammate; RLS: rows you wrote).
  const shareable = rows.filter((f) => !f.is_company && f.owner_id === ctx.userId).map((f) => f.id);
  const sharedWith = new Map<string, string[]>();
  if (shareable.length) {
    let shares: Array<{ flow_id: string; user_id: string }>;
    try {
      shares = await fetchAllPagedIn<{ flow_id: string; user_id: string }>(
        shareable,
        (chunk, f, t) => db.from("engage_flow_shares_current").select("flow_id, user_id, shared").in("flow_id", chunk).eq("shared", true).order("flow_id").order("user_id").range(f, t),
        { label: "flow shares" },
      );
    } catch (e) {
      return fail("shares", e instanceof Error ? e.message : String(e));
    }
    for (const s of shares) sharedWith.set(s.flow_id, [...(sharedWith.get(s.flow_id) ?? []), s.user_id]);
  }
  return NextResponse.json({
    flows: rows.map((f) => ({
      id: f.id, name: f.name, isCompany: f.is_company, steps: f.steps, mine: f.owner_id === ctx.userId, ownerId: f.owner_id,
      sharedWith: !f.is_company && f.owner_id === ctx.userId ? (sharedWith.get(f.id) ?? []) : [],
    })),
  });
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-flows-write", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;
  const db = callerScopedDb(req) ?? (await createClient());
  if ("retire" in body) {
    const { data, error } = await db.from("engage_flows").update({ retired_at: new Date().toISOString() }).eq("id", body.retire).is("retired_at", null).select("id");
    if (error) {
      console.error(`[engage-flows] retire failed id=${body.retire}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't retire that flow." }, { status: 500 });
    }
    if (!data?.length) return NextResponse.json({ error: "Flow not found, or not one you can retire." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }
  if ("share" in body) {
    if (body.userId === ctx.userId) return NextResponse.json({ error: "That's you — pick a teammate." }, { status: 400 });
    // 0436's policy and trigger decide: a live personal flow of yours, a teammate in your company.
    const { error } = await db.from("engage_flow_shares").insert({ company_id: ctx.companyId, flow_id: body.share, user_id: body.userId, shared: body.shared, shared_by: ctx.userId });
    if (error) {
      if (error.code === "42501" || error.code === "P0001" || error.code === "23503") return NextResponse.json({ error: "You can share only a live flow of your own, with someone in your company." }, { status: 404 });
      console.error(`[engage-flows] share failed flow=${body.share}: ${error.message}`);
      return NextResponse.json({ error: "Couldn't change who can use that flow." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }
  let steps: Step[];
  try {
    steps = checkSteps(body.steps.map((s) => ({ ...s, body: s.body ?? "" })));
  } catch (e) {
    if (e instanceof FlowError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  // Ceilings (review 2026-12-20): the picker reads company plus own flows up to 20,000 and fails past that, so one
  // person or the company flows could break it for everyone.
  const liveQ = db.from("engage_flows").select("id", { count: "exact", head: true }).eq("company_id", ctx.companyId).is("retired_at", null);
  const { count: liveFlows, error: cErr } = body.isCompany ? await liveQ.eq("is_company", true) : await liveQ.eq("is_company", false).eq("owner_id", ctx.userId);
  if (cErr) return NextResponse.json({ error: "Couldn't save the flow." }, { status: 500 });
  const ceiling = body.isCompany ? MAX_COMPANY_FLOWS : MAX_OWN_FLOWS;
  if ((liveFlows ?? 0) >= ceiling) return NextResponse.json({ error: `There are already ${ceiling} live ${body.isCompany ? "company" : "personal"} flows. Retire one you no longer use, then save this one.` }, { status: 409 });
  const { data, error } = await db.from("engage_flows").insert({ company_id: ctx.companyId, owner_id: ctx.userId, name: body.name, is_company: body.isCompany, steps }).select("id").single();
  if (error || !data) {
    if (error?.code === "42501") return NextResponse.json({ error: "Only a manager or admin can make a company flow — save it as your own." }, { status: 403 });
    console.error(`[engage-flows] create failed company=${ctx.companyId}: ${error?.message}`);
    return NextResponse.json({ error: "Couldn't save the flow." }, { status: 500 });
  }
  return NextResponse.json({ id: String(data.id) });
}
