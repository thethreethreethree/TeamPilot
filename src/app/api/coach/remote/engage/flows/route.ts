import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { readBody } from "@/lib/api/validate";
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

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "engage-flows-read", windowMs: 60_000, max: 120 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  // The flows you can USE: company flows, your own, and those shared with you now (0436). RLS also lets you READ a flow
  // you can see an enrolment in (0437), so its steps load — those aren't offered here.
  const { data: mineShared, error: mErr } = await db.from("engage_flow_shares_current").select("flow_id").eq("user_id", ctx.userId).eq("shared", true).limit(500);
  if (mErr) {
    console.error(`[engage-flows] shared-with-me read failed company=${ctx.companyId}: ${mErr.message}`);
    return NextResponse.json({ error: "Couldn't load your flows." }, { status: 500 });
  }
  const sharedIds = ((mineShared ?? []) as Array<{ flow_id: string }>).map((s) => String(s.flow_id)).filter((id) => UUID.test(id));
  const usable = [`is_company.eq.true`, `owner_id.eq.${ctx.userId}`, ...(sharedIds.length ? [`id.in.(${sharedIds.join(",")})`] : [])].join(",");
  const { data, error } = await db.from("engage_flows").select("id, name, is_company, steps, owner_id, created_at").is("retired_at", null).or(usable).order("created_at", { ascending: false }).limit(200);
  if (error) {
    console.error(`[engage-flows] read failed company=${ctx.companyId}: ${error.message}`);
    return NextResponse.json({ error: "Couldn't load your flows." }, { status: 500 });
  }
  const rows = (data ?? []) as Array<{ id: string; name: string; is_company: boolean; steps: Step[]; owner_id: string }>;
  // 0436: who each of your personal flows is shared with now (the latest row per flow × teammate; RLS: rows you wrote).
  const shareable = rows.filter((f) => !f.is_company && f.owner_id === ctx.userId).map((f) => f.id);
  const sharedWith = new Map<string, string[]>();
  if (shareable.length) {
    const { data: shares, error: sErr } = await db.from("engage_flow_shares_current").select("flow_id, user_id, shared").in("flow_id", shareable).eq("shared", true).limit(1000);
    if (sErr) {
      console.error(`[engage-flows] shares read failed company=${ctx.companyId}: ${sErr.message}`);
      return NextResponse.json({ error: "Couldn't load your flows." }, { status: 500 });
    }
    for (const s of (shares ?? []) as Array<{ flow_id: string; user_id: string }>) sharedWith.set(s.flow_id, [...(sharedWith.get(s.flow_id) ?? []), s.user_id]);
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
  const { data, error } = await db.from("engage_flows").insert({ company_id: ctx.companyId, owner_id: ctx.userId, name: body.name, is_company: body.isCompany, steps }).select("id").single();
  if (error || !data) {
    if (error?.code === "42501") return NextResponse.json({ error: "Only a manager or admin can make a company flow — save it as your own." }, { status: 403 });
    console.error(`[engage-flows] create failed company=${ctx.companyId}: ${error?.message}`);
    return NextResponse.json({ error: "Couldn't save the flow." }, { status: 500 });
  }
  return NextResponse.json({ id: String(data.id) });
}
