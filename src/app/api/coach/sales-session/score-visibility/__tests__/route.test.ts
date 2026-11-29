import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /api/coach/sales-session/score-visibility (0401). Pinned: anyone in the company reads it; only a company admin sets it; a set is appended and audited; a failed read is a 500. */
const st = vi.hoisted(() => ({ ctx: null as Record<string, unknown> | null, rows: [] as unknown[], inserts: [] as unknown[], readError: null as unknown, audits: [] as unknown[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: unknown) => void st.audits.push(e)) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.limit = async () => ({ data: st.rows, error: st.readError });
      q.insert = async (row: unknown) => (st.inserts.push(row), { error: null });
      return q;
    },
  }),
}));
import { GET, POST } from "../route";

const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/sales-session/score-visibility", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
  st.rows = [];
  st.inserts = [];
  st.audits = [];
  st.readError = null;
});

describe("who sees scores — the setting", () => {
  it("anyone in the company reads it; unset is today's rule; the latest row wins", async () => {
    let j = await (await GET(new NextRequest("http://x"))).json();
    expect(j).toEqual({ settings: { door: "rep_and_managers", remote: "rep_and_managers" }, canEdit: false });
    st.rows = [{ scorecard: "remote", visibility: "admins" }, { scorecard: "remote", visibility: "everyone" }];
    j = await (await GET(new NextRequest("http://x"))).json();
    expect(j.settings.remote).toBe("admins");
  });
  it("a failed read is a 500, not today's rule", async () => {
    st.readError = { message: "down" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await GET(new NextRequest("http://x"))).status).toBe(500);
  });
  it("only a company admin sets it; the set is appended and audited", async () => {
    expect((await post({ scorecard: "door", visibility: "managers" })).status).toBe(403);
    expect(st.inserts).toEqual([]);
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: true };
    expect((await post({ scorecard: "door", visibility: "nobody" })).status).toBe(400);
    expect((await post({ scorecard: "door", visibility: "managers" })).status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "co1", scorecard: "door", visibility: "managers", set_by: "u1" }]);
    expect(st.audits).toHaveLength(1);
  });
  it("signed out → 401", async () => {
    st.ctx = null;
    expect((await GET(new NextRequest("http://x"))).status).toBe(401);
    expect((await post({ scorecard: "door", visibility: "managers" })).status).toBe(401);
  });
});
