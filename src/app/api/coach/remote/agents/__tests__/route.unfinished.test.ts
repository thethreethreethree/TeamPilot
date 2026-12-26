import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review round 55: GET agents also lists runs that took their claim and saved no result. Pinned: they are read only for
 * the agents the caller's own client returned (none for someone who may not see agents), pinned to the caller's company,
 * with the service client; they come back apart from `runs`; a failed read (or no service client) is null, never [].
 */
const st = vi.hoisted(() => ({
  agents: [] as Array<{ id: string }>,
  runs: [] as Array<Record<string, unknown>>,
  read: vi.fn(),
  adminThrows: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => { if (st.adminThrows) throw new Error("no service key"); return { admin: true }; }) }));
vi.mock("@/lib/coach/remote/engage/unfinishedRuns", () => ({ readUnfinishedRuns: st.read }));
const q = (table: string) => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "is", "order", "limit", "in", "eq"]) b[m] = () => b;
  b.range = async (from: number) => ({ data: table === "agents" && from === 0 ? st.agents : [], error: null });
  b.then = (r: (v: unknown) => unknown) => r({ data: table === "agent_runs" ? st.runs : [], error: null });
  return b;
};
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: q }) }));
import { NextRequest } from "next/server";
import { GET } from "../route";
const get = async () => (await GET(new NextRequest("http://x/api"))).json();

beforeEach(() => {
  st.agents = [{ id: "a1" }, { id: "a2" }];
  st.runs = [{ id: 3, agent_id: "a1", skipped: null, test: false }];
  st.read.mockReset();
  st.adminThrows = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET agents: runs that started and saved no result", () => {
  it("are read for the caller's visible agents, in the caller's company, and returned apart from runs", async () => {
    st.read.mockResolvedValue([{ agent_id: "a2", created_at: "2026-12-20T10:00:00.000Z" }]);
    const j = await get();
    expect(st.read).toHaveBeenCalledTimes(1);
    expect(st.read.mock.calls[0]?.slice(0, 3)).toEqual([{ admin: true }, "co1", ["a1", "a2"]]);
    expect(j.unfinished).toEqual([{ agent_id: "a2", created_at: "2026-12-20T10:00:00.000Z" }]);
    expect(j.runs.map((r: { id: number }) => r.id)).toEqual([3]);
  });
  it("someone whose client sees no agents gets none, and nothing is read for them", async () => {
    st.agents = [];
    const j = await get();
    expect(st.read).not.toHaveBeenCalled();
    expect(j.unfinished).toEqual([]);
  });
  it("a failed read is null, never an empty list", async () => {
    st.read.mockResolvedValue("failed");
    const j = await get();
    expect(j.unfinished).toBeNull();
    expect(j.agents).toHaveLength(2);
  });
  it("no service client is a failed read too", async () => {
    st.adminThrows = true;
    const j = await get();
    expect(st.read).not.toHaveBeenCalled();
    expect(j.unfinished).toBeNull();
  });
});
