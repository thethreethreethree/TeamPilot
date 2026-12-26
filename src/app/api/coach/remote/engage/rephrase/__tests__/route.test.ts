import { describe, it, expect, vi, beforeEach } from "vitest";
import { rephraseRunKey } from "@/lib/coach/remote/askRunKey";
// The run claim (sweep 2026-12-26): the real withAiRunClaim over a stand-in once_claims store.
const claims = vi.hoisted(() => ({ held: new Set<string>(), calls: [] as Array<[string, string]> }));
vi.mock("@/lib/coach/remote/onceClaims", () => ({
  claimOnce: async (_db: unknown, c: { key: string }) => (claims.calls.push(["claim", c.key]), claims.held.has(c.key) ? "taken" : "won"),
  releaseOnce: async (_db: unknown, c: { key: string }) => void claims.calls.push(["release", c.key]),
  releaseStaleOnce: async () => false,
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ admin: true }) }));
beforeEach(() => {
  claims.held.clear();
  claims.calls = [];
});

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

describe("rephrase run claim (sweep 2026-12-26)", () => {
  it("the same text in the same tone pressed again while it runs: 409 busy, and the AI is asked once", async () => {
    expect((await post({ text, tone: "direct" })).status).toBe(200);
    const key = rephraseRunKey("r1", { text, tone: "direct" });
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    claims.held.add(key);
    const r = await post({ text, tone: "direct" });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.calls).toHaveLength(1);
  });
  it("another tone is not held; a refusal before the run takes no claim", async () => {
    claims.held.add(rephraseRunKey("r1", { text, tone: "direct" }));
    expect((await post({ text, tone: "shorter" })).status).toBe(200);
    claims.calls = [];
    expect((await post({ text: "hi", tone: "shorter" })).status).toBe(400);
    expect(claims.calls).toEqual([]);
  });
});
