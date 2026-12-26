import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { agentDraftCoach } from "@/lib/claude";
import { canUseFlow } from "@/lib/coach/remote/engage/agents";
import { AGENT_DRAFT_SYSTEM, DESCRIPTION_MAX, DESCRIPTION_MIN, agentDraftPrompt, parseAgentDraft, type DraftRefs } from "@/lib/coach/remote/engage/agentDraft";
import { readJsonObject } from "@/lib/api/readJsonObject";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { withAiRunClaim } from "@/lib/api/aiRunClaim";
import { agentDraftRunKey } from "@/lib/coach/remote/askRunKey";

/**
 * POST /api/coach/remote/agents/draft { description } (managers and admins, who make agents) — natural-language agent
 * creation (Gong C-AI-18). Proposes one agent from the manager's words and returns it for the agent editor; nothing is
 * stored — the manager saves through the ordinary agents route, with its checks (§3.3). The model is given the company's
 * live trackers, the flows THIS manager may use (canUseFlow) and the active team, read through the caller's own client
 * (RLS), each as a number it can name — never an id. The AI-off verdict comes from the call (r.suppressed, §2.2).
 * The same words pressed again while the first draft is written are a 409 busy answer, not a second paid draft: the run
 * is claimed for the asker and the words after the cheap checks (askRunKey.agentDraftRunKey, aiRunClaim; sweep 2026-12-26).
 */
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-agent-draft", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const mgr = await requireSalesCoachManager(req);
  if (!mgr) return NextResponse.json({ error: "Only a manager or admin can make agents." }, { status: 403 });
  let b: { description?: unknown };
  try {
    b = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const description = typeof b.description === "string" ? b.description.trim() : "";
  if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) return NextResponse.json({ error: `Say what the agent should do in ${DESCRIPTION_MIN} to ${DESCRIPTION_MAX.toLocaleString("en-US")} characters.` }, { status: 400 });
  const db = callerScopedDb(req) ?? (await createClient());
  const [tr, fl, pr] = await Promise.all([
    db.from("keyword_trackers").select("id, name").eq("active", true).order("name").limit(200),
    // Filtered in the query and paged (review 2026-12-20): the newest 200 visible flows included reps' own flows a
    // manager sees through enrolments (0437), which the filter below then dropped, pushing older company flows out.
    fetchAllPagedResult<{ id: string; name: string; company_id: string; owner_id: string; is_company: boolean; retired_at: string | null }>(
      (f, t) => db.from("engage_flows").select("id, name, company_id, owner_id, is_company, retired_at").eq("company_id", mgr.companyId).is("retired_at", null).or(`is_company.eq.true,owner_id.eq.${mgr.userId}`).order("created_at", { ascending: false }).order("id", { ascending: false }).range(f, t),
      { label: "agent draft flows", maxRows: 2_000 },
    ),
    db.from("profiles").select("id, full_name").eq("company_id", mgr.companyId).eq("status", "active").order("full_name").limit(300),
  ]);
  if (tr.error || fl.error || pr.error) {
    console.error(`[agent-draft] lists failed: ${tr.error?.message ?? fl.error?.message ?? pr.error?.message}`);
    return NextResponse.json({ error: "Couldn't read your trackers, flows and team — try again." }, { status: 500 });
  }
  const refs: DraftRefs = {
    trackers: ((tr.data ?? []) as Array<{ id: string; name: string }>).map((t) => ({ id: String(t.id), name: t.name })),
    flows: ((fl.data ?? []) as Array<{ id: string; name: string; company_id: string; owner_id: string; is_company: boolean; retired_at: string | null }>)
      .filter((f) => canUseFlow(f, { company_id: mgr.companyId, owner_id: mgr.userId }))
      .map((f) => ({ id: String(f.id), name: f.name })),
    reps: ((pr.data ?? []) as Array<{ id: string; full_name: string | null }>).filter((p) => p.full_name).map((p) => ({ id: String(p.id), name: p.full_name! })),
  };
  return withAiRunClaim({ key: agentDraftRunKey(mgr.userId, description), companyId: mgr.companyId, maxDurationSeconds: maxDuration, label: "agent-draft" }, async () => {
    const r = await agentDraftCoach({ companyId: mgr.companyId, systemPrompt: AGENT_DRAFT_SYSTEM, userMessage: agentDraftPrompt(description, refs) });
    if (r.suppressed) return NextResponse.json({ error: "The AI is off for your company, so it can't draft an agent. Build it with New agent." }, { status: 409 });
    const draft = parseAgentDraft(r.text, refs);
    if (!draft) {
      console.error(`[agent-draft] unusable draft company=${mgr.companyId} model=${r.model}`);
      return NextResponse.json({ error: "Couldn't tell when that agent should run or what it should do. Say it another way, or start from New agent." }, { status: 422 });
    }
    return NextResponse.json({ draft });
  });
}
