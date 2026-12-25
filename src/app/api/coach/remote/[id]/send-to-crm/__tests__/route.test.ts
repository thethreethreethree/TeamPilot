import { describe, it, expect, vi, beforeEach } from "vitest";

/** POST send-to-crm (0330): whoever can open the call queues a call.to_crm with ids only; no endpoint → a clear 409. */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({}) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const st = vi.hoisted(() => ({ rpc: vi.fn(), filters: [] as Array<[string, unknown]>, count: { count: 2 as number | null, error: null as { message: string } | null } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: st.rpc,
    from: (table: string) => {
      st.filters.push(["from", table]);
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => { st.filters.push([k, v]); return q; },
        then: (res: (v: unknown) => unknown) => Promise.resolve(st.count).then(res),
      };
      return q;
    },
  }),
}));
import { getSession } from "@/lib/data/salesCoach";
import { GET, POST } from "../route";

const call = () => POST(new Request("http://x", { method: "POST" }) as never, { params: Promise.resolve({ id: "s1" }) });
const S = { id: "s1", companyId: "co1", context: "phone", sessionKind: "sales", status: "ended" };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSession).mockResolvedValue(S as never);
  st.rpc.mockResolvedValue({ data: 1, error: null });
  process.env.RSS_WEBHOOK_SIGNING_SECRET = "test-master";
});

describe("send-to-crm", () => {
  it("signing not set up on the server → 503 in plain words, and nothing is queued (§1.5.3)", async () => {
    delete process.env.RSS_WEBHOOK_SIGNING_SECRET;
    const r = await call();
    expect(r.status).toBe(503);
    expect((await r.json()).error).toMatch(/isn't switched on for ELOSTATE yet.*Nothing was sent/);
    expect(st.rpc).not.toHaveBeenCalled();
  });
  it("queues the call (ids only) for the company's CRM endpoints", async () => {
    expect(await (await call()).json()).toEqual({ queued: 1 });
    expect(st.rpc).toHaveBeenCalledWith("rss_webhook_enqueue", { p_company: "co1", p_event: "call.to_crm", p_payload: { sessionId: "s1", sentBy: "rep1" } });
  });
  it("no CRM connected → 409 saying where an admin sets it up", async () => {
    st.rpc.mockResolvedValue({ data: 0, error: null });
    const r = await call();
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/Protection → Webhooks/);
  });
  it("a call the caller can't open is 404; a meeting or a live call is refused", async () => {
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await call()).status).toBe(404);
    vi.mocked(getSession).mockResolvedValueOnce({ ...S, sessionKind: "meeting" } as never);
    expect((await call()).status).toBe(409);
    vi.mocked(getSession).mockResolvedValueOnce({ ...S, status: "active" } as never);
    expect((await call()).status).toBe(409);
    expect(st.rpc).not.toHaveBeenCalled();
  });
});

describe("send-to-crm read-back (supervisor round 34 risk sweep)", () => {
  const read = () => GET(new Request("http://x") as never, { params: Promise.resolve({ id: "s1" }) });
  it("counts only this call's CRM deliveries in the caller's company", async () => {
    st.filters = [];
    st.count = { count: 2, error: null };
    expect(await (await read()).json()).toEqual({ deliveries: 2 });
    expect(st.filters).toEqual([["from", "webhook_deliveries"], ["company_id", "co1"], ["event", "call.to_crm"], ["payload->>sessionId", "s1"]]);
  });
  it("a call the caller can't open is 404, and nothing is counted", async () => {
    st.filters = [];
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await read()).status).toBe(404);
    expect(st.filters).toEqual([]);
  });
  it("a failed count is a 500 with a sentence, never zero", async () => {
    st.count = { count: null, error: { message: "boom" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await read();
    expect(r.status).toBe(500);
    expect((await r.json()).error).toBe("Couldn't read whether it was sent.");
    st.count = { count: 2, error: null };
  });
});
