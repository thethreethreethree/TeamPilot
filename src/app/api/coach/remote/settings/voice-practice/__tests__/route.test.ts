import { describe, it, expect, vi, beforeEach } from "vitest";

/** Voice practice minutes setting (0538, D9): admins set it; a minutes figure that can't be read is never shown as none
 *  used; off is said explicitly. */
const st: { isAdmin: boolean; allowance: Record<string, unknown>; inserts: unknown[]; insertError: unknown; audits: unknown[] } = {
  isAdmin: true, allowance: { state: "ok", capMinutes: 60, usedSeconds: 90, setAt: null }, inserts: [], insertError: null, audits: [],
};
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: async () => ({ userId: "u1", companyId: "c1", isAdmin: st.isAdmin }) }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: async (_a: unknown, e: unknown) => void st.audits.push(e) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert: async (r: unknown) => { st.inserts.push(r); return { error: st.insertError }; } }) }),
}));
vi.mock("@/lib/coach/v5/voicePractice", async (orig) => ({ ...(await orig<typeof import("@/lib/coach/v5/voicePractice")>()), voicePracticeAllowance: async () => st.allowance }));
import { GET, PUT } from "../route";

const put = (body: unknown) => PUT(new Request("http://x", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as never);
beforeEach(() => {
  st.isAdmin = true;
  st.allowance = { state: "ok", capMinutes: 60, usedSeconds: 90, setAt: null };
  st.inserts = [];
  st.insertError = null;
  st.audits = [];
});

describe("GET", () => {
  it("answers the state and this month's minutes", async () => {
    const res = await GET(new Request("http://x") as never);
    expect(await res.json()).toMatchObject({ state: "ok", capMinutes: 60, usedMinutes: 1.5, canManage: true });
  });
  it("an unreadable allowance is a 500, not zero used", async () => {
    st.allowance = { state: "unknown" };
    const res = await GET(new Request("http://x") as never);
    expect(res.status).toBe(500);
  });
});

describe("PUT", () => {
  it("a non-admin is refused and nothing is written", async () => {
    st.isAdmin = false;
    expect((await put({ minutesPerMonth: 60 })).status).toBe(403);
    expect(st.inserts).toEqual([]);
  });
  it("a number out of range is refused, never read as off", async () => {
    expect((await put({ minutesPerMonth: 0 })).status).toBe(400);
    expect((await put({})).status).toBe(400);
    expect(st.inserts).toEqual([]);
  });
  it("sets the minutes, appended with an audit row", async () => {
    expect((await put({ minutesPerMonth: 120 })).status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "c1", minutes_per_month: 120, set_by: "u1" }]);
    expect(st.audits[0]).toMatchObject({ action: "voice_practice.set", meta: { minutesPerMonth: 120 } });
  });
  it("turns off only when asked to", async () => {
    expect((await put({ off: true })).status).toBe(200);
    expect(st.inserts).toEqual([{ company_id: "c1", minutes_per_month: null, set_by: "u1" }]);
    expect(st.audits[0]).toMatchObject({ meta: { off: true } });
  });
  it("a failed write says so and records no audit row", async () => {
    st.insertError = { code: "57014", message: "timeout" };
    expect((await put({ minutesPerMonth: 30 })).status).toBe(500);
    expect(st.audits).toEqual([]);
  });
});
