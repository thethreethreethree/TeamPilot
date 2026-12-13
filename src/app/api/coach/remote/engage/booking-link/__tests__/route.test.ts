import { describe, it, expect, vi, beforeEach } from "vitest";

/** /api/coach/remote/engage/booking-link (0489; C-ENG-52): own link read; https only; null clears; failures said. */
const st = vi.hoisted(() => ({
  one: { data: null as unknown, error: null as null | { message: string } },
  inserts: [] as Array<Record<string, unknown>>,
  insertError: null as null | { code: string; message: string },
  eqs: [] as Array<[string, unknown]>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit"]) q[m] = () => q;
      q.eq = (k: string, v: unknown) => (st.eqs.push([k, v]), q);
      q.maybeSingle = async () => st.one;
      q.insert = async (row: Record<string, unknown>) => (st.inserts.push(row), { error: st.insertError });
      return q;
    },
  }),
}));
import { GET, POST } from "../route";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";

const req = (b?: unknown) => new Request("http://x/api/coach/remote/engage/booking-link", b === undefined ? {} : { method: "POST", body: JSON.stringify(b), headers: { "content-type": "application/json" } }) as never;
beforeEach(() => {
  st.one = { data: null, error: null };
  st.inserts = [];
  st.insertError = null;
  st.eqs = [];
});

describe("booking-link route", () => {
  it("GET reads the caller's own newest link", async () => {
    st.one = { data: { url: "https://x.com/r" }, error: null };
    const r = await GET(req());
    expect(await r.json()).toEqual({ url: "https://x.com/r" });
    expect(st.eqs).toEqual([["user_id", "u1"]]);
  });
  it("GET: a failed read is a 500, never 'no link'", async () => {
    st.one = { data: null, error: { message: "boom" } };
    expect((await GET(req())).status).toBe(500);
  });
  it("POST saves a clean https link as the caller, and null clears", async () => {
    expect((await POST(req({ url: " https://calendly.com/rae " }))).status).toBe(200);
    expect((await POST(req({ url: null }))).status).toBe(200);
    expect(st.inserts).toEqual([
      { company_id: "co1", user_id: "u1", url: "https://calendly.com/rae" },
      { company_id: "co1", user_id: "u1", url: null },
    ]);
  });
  it("POST refuses anything but an https link, in words", async () => {
    const r = await POST(req({ url: "javascript:alert(1)" }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/https/);
    expect(st.inserts).toEqual([]);
  });
  it("POST: a failed write is a 500; signed out is a 401", async () => {
    st.insertError = { code: "42501", message: "rls" };
    expect((await POST(req({ url: "https://x.com/r" }))).status).toBe(500);
    vi.mocked(resolveApiAuth).mockResolvedValueOnce(null as never);
    expect((await GET(req())).status).toBe(401);
  });
});
