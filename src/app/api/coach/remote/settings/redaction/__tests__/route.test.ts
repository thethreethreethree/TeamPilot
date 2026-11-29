import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /api/coach/remote/settings/redaction (0404). Pinned: anyone in the company reads it; only a company admin sets it; a set is appended, audited, and the cache forgotten. */
const st = vi.hoisted(() => ({ ctx: null as Record<string, unknown> | null, inserts: [] as unknown[], audits: [] as unknown[], forgot: [] as string[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: unknown) => void st.audits.push(e)) }));
vi.mock("@/lib/coach/remote/redactionSettings", () => ({ healthRedactionOn: vi.fn(async () => false), forgetRedactionSetting: (c: string) => void st.forgot.push(c) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: async (row: unknown) => (st.inserts.push(row), { error: null }) }) }) }));
import { GET, POST } from "../route";

const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/remote/settings/redaction", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
  st.inserts = [];
  st.audits = [];
  st.forgot = [];
});
describe("health redaction setting route", () => {
  it("anyone in the company reads it", async () => {
    expect(await (await GET(new NextRequest("http://x"))).json()).toEqual({ healthDetails: false, canEdit: false });
  });
  it("only a company admin sets it; appended, audited, cache forgotten", async () => {
    expect((await post({ healthDetails: true })).status).toBe(403);
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: true };
    expect((await post({ healthDetails: "yes" })).status).toBe(400);
    expect((await post({ healthDetails: true })).status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "co1", health_details: true, set_by: "u1" }]);
    expect(st.audits).toHaveLength(1);
    expect(st.forgot).toEqual(["co1"]);
  });
});
