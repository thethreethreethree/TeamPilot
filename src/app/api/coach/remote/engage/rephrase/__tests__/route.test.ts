import { describe, it, expect, vi, beforeEach } from "vitest";

/** POST /api/coach/remote/engage/rephrase (C-ENG-42). Pinned: signed in; a known tone and 10-4000 characters; the
 *  call's own "off" verdict is a 409 (not control-exempt); an invented number is a 502, never returned as their email. */
const st = vi.hoisted(() => ({ auth: true, result: { text: "", suppressed: false }, calls: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => (st.auth ? { userId: "r1", companyId: "co1" } : null)) }));
vi.mock("@/lib/claude", () => ({ emailRephraseCoach: vi.fn(async (a: Record<string, unknown>) => (st.calls.push(a), st.result)) }));
import { POST } from "../route";
const post = (b: unknown) => POST(new Request("http://t/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }) as never);
const text = "Hi Sam, the plan is $65 a month for 12 months.";

beforeEach(() => {
  st.auth = true;
  st.calls = [];
  st.result = { text: "Sam — $65 a month, for 12 months.", suppressed: false };
});

describe("rephrase", () => {
  it("signed in; a known tone; 10 to 4000 characters", async () => {
    st.auth = false;
    expect((await post({ text, tone: "shorter" })).status).toBe(401);
    st.auth = true;
    expect((await post({ text, tone: "angrier" })).status).toBe(400);
    expect((await post({ text: "hi", tone: "shorter" })).status).toBe(400);
    expect(st.calls).toEqual([]);
  });
  it("returns the rewrite, asked for the company", async () => {
    const r = await post({ text, tone: "direct" });
    expect(await r.json()).toEqual({ text: "Sam — $65 a month, for 12 months." });
    expect(st.calls[0]).toMatchObject({ companyId: "co1" });
  });
  it("AI off is a 409; an invented number is a 502", async () => {
    st.result = { text: "x", suppressed: true };
    expect((await post({ text, tone: "shorter" })).status).toBe(409);
    st.result = { text: "Sam — $49 a month, for 12 months.", suppressed: false };
    const r = await post({ text, tone: "shorter" });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/your email is unchanged/);
  });
});
