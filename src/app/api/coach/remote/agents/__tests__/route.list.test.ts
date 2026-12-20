import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET agents (review 2026-12-20): every live agent is listed, not the newest 100 (an older one kept firing where no
 * manager could see or turn it off), and a quiet agent's latest runs are read on their own when busier agents fill the
 * company's newest 100 runs.
 */
const st = vi.hoisted(() => ({ agents: [] as Array<{ id: string }>, runs: [] as Array<Record<string, unknown>>, quietErr: false, perAgentReads: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  let agentId: string | null = null;
  let waiting = false;
  for (const m of ["select", "is", "order", "limit", "in"]) b[m] = () => b;
  b.eq = (c: string, v: string) => ((c === "agent_id" ? (agentId = v) : c === "skipped" ? (waiting = true) : null), b);
  b.range = async (from: number, to: number) =>
    table === "agents" ? { data: st.agents.slice(from, to + 1), error: null } : { data: waiting || from > 0 ? [] : [], error: null };
  b.then = (r: (v: unknown) => unknown) => {
    if (table !== "agent_runs") return r({ data: [], error: null });
    if (agentId) {
      st.perAgentReads.push(agentId);
      if (st.quietErr) return r({ data: null, error: { message: "boom" } });
      return r({ data: st.runs.filter((x) => x.agent_id === agentId).slice(0, 5), error: null });
    }
    return r({ data: st.runs.filter((x) => x.agent_id === "busy").slice(0, 100), error: null });
  };
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = async () => GET(new NextRequest("http://x/api"));

beforeEach(() => {
  st.agents = [{ id: "busy" }, ...Array.from({ length: 1149 }, (_, i) => ({ id: `a${i}` }))];
  st.runs = [
    ...Array.from({ length: 100 }, (_, i) => ({ id: 1000 - i, agent_id: "busy", skipped: null, test: false })),
    { id: 5, agent_id: "a1148", skipped: null, test: false },
  ];
  st.quietErr = false;
  st.perAgentReads = [];
});

describe("GET agents: every agent and each one's latest runs", () => {
  it("lists agents past the first page and finds a quiet agent's runs", async () => {
    const j = await (await get()).json();
    expect(j.agents).toHaveLength(1150);
    expect(j.runs.some((r: { agent_id: string }) => r.agent_id === "a1148")).toBe(true);
    expect(st.perAgentReads).not.toContain("busy"); // already has its runs in the newest 100
  });
  it("a failed read of a quiet agent's runs is a 500, never a card with no runs", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    st.quietErr = true;
    expect((await get()).status).toBe(500);
  });
});
