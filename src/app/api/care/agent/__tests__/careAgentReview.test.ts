import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C.A.R.E agent-routes review (2026-12-14), the fixes that live outside the data-layer error sweep:
 *   - the assign roster lists only people who may hold a conversation (deriveCareAccess), never a removed
 *     member, and a failed read is a 500, not an empty team;
 *   - a failed tenant-config read throws (it gates pausing and quotas), never reads as "no config";
 *   - the agent AI tools get the admin-uploaded knowledge, fenced, alongside the product context;
 *   - the knowledge list filters by outcome IN the query (inner join), not after the limit;
 *   - a non-uuid capturedBy is a 400.
 */

type Result = { data: unknown; error: { message: string } | null };
let RESULT: Result = { data: null, error: null };
const calls: Array<[string, unknown[]]> = [];

function builder(result: () => Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "is", "in", "not", "gte", "lte", "order", "limit", "range", "maybeSingle", "or"]) {
    q[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      return q;
    };
  }
  (q as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve(result());
  return q;
}
const sbClient = { from: (t: string) => (calls.push(["from", [t]]), builder(() => RESULT)) };

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => sbClient) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => sbClient) }));
vi.mock("@/lib/api/careAgentAuth", async (orig) => {
  const real = await orig<typeof import("@/lib/api/careAgentAuth")>();
  return { ...real, requireCareAgent: vi.fn() };
});

import { GET as teamGET } from "@/app/api/care/agent/team/route";
import { GET as knowledgeGET } from "@/app/api/care/agent/knowledge/route";
import { requireCareAgent } from "@/lib/api/careAgentAuth";
import { getCareTenantConfigByCompanyId, resolveCareTenantByEmbedToken } from "@/lib/care/config";
import { getActiveKnowledgeForCompany, getAgentGroundingForCompany } from "@/lib/care/knowledgeDocs";
import { listKnowledgeResolutions } from "@/lib/data/care";

const ERR: Result = { data: null, error: { message: "connection reset" } };

beforeEach(() => {
  RESULT = { data: null, error: null };
  calls.length = 0;
  vi.mocked(requireCareAgent).mockResolvedValue({
    ok: true,
    sb: sbClient,
    agentId: "a1",
    isAdmin: false,
    isAgent: true,
    companyId: "co1",
  } as never);
});

describe("GET /api/care/agent/team — only people who can hold a conversation", () => {
  it("drops non-agents and removed members; keeps agents and admins", async () => {
    RESULT = {
      data: [
        { id: "agent", full_name: "Ann", role: "member", is_support_agent: true, status: "active" },
        { id: "ceo", full_name: "Cee", role: "CEO", is_support_agent: false, status: "active" },
        { id: "rep", full_name: "Rep", role: "member", is_support_agent: false, status: "active" },
        { id: "gone", full_name: "Gone", role: "member", is_support_agent: true, status: "removed" },
      ],
      error: null,
    };
    const res = await teamGET();
    expect(res.status).toBe(200);
    const ids = ((await res.json()).agents as Array<{ id: string }>).map((a) => a.id).sort();
    expect(ids).toEqual(["agent", "ceo"]);
  });
  it("500s on a read error instead of an empty roster", async () => {
    RESULT = ERR;
    expect((await teamGET()).status).toBe(500);
  });
});

describe("tenant config and knowledge reads fail loud", () => {
  it("getCareTenantConfigByCompanyId throws on a read error (it gates pausing and quotas)", async () => {
    RESULT = ERR;
    await expect(getCareTenantConfigByCompanyId("co1")).rejects.toThrow(/care_tenant_config read failed/);
  });
  it("getCareTenantConfigByCompanyId returns null when there is genuinely no config", async () => {
    RESULT = { data: null, error: null };
    expect(await getCareTenantConfigByCompanyId("co1")).toBeNull();
  });
  it("resolveCareTenantByEmbedToken throws on a read error — not 'tenant_unknown' (a dead widget and a false event)", async () => {
    RESULT = ERR;
    await expect(resolveCareTenantByEmbedToken({ embedToken: "t", origin: null, userAgent: null })).rejects.toThrow(
      /embed token failed/
    );
  });
  it("getActiveKnowledgeForCompany throws on a read error", async () => {
    RESULT = ERR;
    await expect(getActiveKnowledgeForCompany("co1")).rejects.toThrow(/care knowledge read failed/);
  });
});

describe("agent AI grounding includes the uploaded knowledge", () => {
  it("appends the active knowledge, fenced as data, after the product context", async () => {
    // maybeSingle resolves once per read: config (no row) then knowledge (active doc)
    const seq: Result[] = [
      { data: null, error: null },
      { data: { content: "We ship to Canada.", status: "active" }, error: null },
    ];
    let n = 0;
    const origFrom = sbClient.from;
    sbClient.from = () => builder(() => seq[Math.min(n++, seq.length - 1)]!) as never;
    try {
      const g = await getAgentGroundingForCompany("co-not-elostate");
      expect(g).toContain("We ship to Canada.");
      expect(g).toMatch(/BUSINESS_KNOWLEDGE_START/);
    } finally {
      sbClient.from = origFrom;
    }
  });
  it("is just the product context when no knowledge is active", async () => {
    RESULT = { data: null, error: null };
    const g = await getAgentGroundingForCompany("co-not-elostate");
    expect(g).not.toMatch(/BUSINESS_KNOWLEDGE_START/);
    expect(g.length).toBeGreaterThan(0);
  });
});

describe("knowledge list", () => {
  it("filters by outcome in the query via the durability inner join", async () => {
    RESULT = { data: [], error: null };
    await listKnowledgeResolutions({ companyId: "co1", outcome: "reopened" });
    const sel = calls.find(([m, a]) => m === "select" && String(a[0]).includes("support_durability_checks!inner"));
    expect(sel).toBeTruthy();
    expect(calls.some(([m, a]) => m === "eq" && a[0] === "support_durability_checks.outcome" && a[1] === "reopened")).toBe(true);
  });
  it("throws when the category read fails, not an empty filter list", async () => {
    let n = 0;
    const origFrom = sbClient.from;
    // 1st read: resolutions ok (none) → 2nd read: categories error
    sbClient.from = () => builder(() => (n++ === 0 ? { data: [], error: null } : ERR)) as never;
    try {
      await expect(listKnowledgeResolutions({ companyId: "co1" })).rejects.toThrow(/knowledge categories/);
    } finally {
      sbClient.from = origFrom;
    }
  });
  it("a non-uuid capturedBy is a 400", async () => {
    const req = { nextUrl: new URL("https://x/api/care/agent/knowledge?capturedBy=bob") } as never;
    expect((await knowledgeGET(req)).status).toBe(400);
  });
});
