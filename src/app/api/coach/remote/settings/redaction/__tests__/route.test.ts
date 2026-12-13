import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** /api/coach/remote/settings/redaction (0404). Pinned: anyone in the company reads it; only a company admin sets it; a set is appended, audited, and the cache forgotten. */
const st = vi.hoisted(() => ({ ctx: null as Record<string, unknown> | null, inserts: [] as Array<[string, unknown]>, audits: [] as unknown[], forgot: [] as string[], terms: [] as string[] }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async (_a: unknown, e: unknown) => void st.audits.push(e)) }));
vi.mock("@/lib/coach/remote/redactionSettings", () => ({ healthRedactionOn: vi.fn(async () => false), redactionTerms: vi.fn(async () => st.terms), forgetRedactionSetting: (c: string) => void st.forgot.push(c) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (t: string) => ({ insert: async (row: unknown) => (st.inserts.push([t, row]), { error: null }) }) }) }));
import { GET, POST } from "../route";

const post = (b: unknown) => POST(new NextRequest("http://x/api/coach/remote/settings/redaction", { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }));
beforeEach(() => {
  st.ctx = { userId: "u1", companyId: "co1", isAdmin: false };
  st.inserts = [];
  st.audits = [];
  st.forgot = [];
  st.terms = ["Project Falcon"];
});
describe("health redaction setting route", () => {
  it("anyone in the company reads it", async () => {
    // 0474: a rep sees how many custom terms there are, never the list.
    expect(await (await GET(new NextRequest("http://x"))).json()).toEqual({ healthDetails: false, canEdit: false, termCount: 1 });
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: true };
    expect(await (await GET(new NextRequest("http://x"))).json()).toEqual({ healthDetails: false, canEdit: true, termCount: 1, terms: ["Project Falcon"] });
  });
  it("only a company admin sets it; appended, audited, cache forgotten", async () => {
    expect((await post({ healthDetails: true })).status).toBe(403);
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: true };
    expect((await post({ healthDetails: "yes" })).status).toBe(400);
    expect((await post({ healthDetails: true })).status).toBe(200);
    expect(st.inserts).toEqual([["company_redaction_settings", { company_id: "co1", health_details: true, set_by: "u1" }]]);
    expect(st.audits).toHaveLength(1);
    expect(st.forgot).toEqual(["co1"]);
  });
  it("0474: an admin sets the terms — cleaned, appended, audited by count only, cache forgotten; a bad term is refused", async () => {
    expect((await post({ terms: "Falcon" })).status).toBe(403);
    st.ctx = { userId: "u1", companyId: "co1", isAdmin: true };
    const bad = await post({ terms: "Falcon\nx" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/2 to 60/);
    expect((await post({ terms: "a*b(c)" })).status).toBe(400);
    expect((await post({ terms: "x", healthDetails: true })).status).toBe(400);
    expect(st.inserts).toEqual([]);
    const r = await post({ terms: "  Project   Falcon \n\nACME\nacme\nOrderHub" });
    expect(r.status).toBe(200);
    expect((await r.json()).terms).toEqual(["Project Falcon", "ACME", "OrderHub"]);
    expect(st.inserts).toEqual([["company_redaction_terms", { company_id: "co1", terms: ["Project Falcon", "ACME", "OrderHub"], set_by: "u1" }]]);
    expect(st.audits).toEqual([expect.objectContaining({ action: "redaction.terms_set", meta: { count: 3 } })]);
    expect(JSON.stringify(st.audits)).not.toContain("Falcon");
    expect(st.forgot).toEqual(["co1"]);
  });
});
