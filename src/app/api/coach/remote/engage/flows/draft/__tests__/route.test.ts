import { describe, it, expect, vi, beforeEach } from "vitest";
import { flowDraftRunKey } from "@/lib/coach/remote/askRunKey";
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

/** C-AI-30 POST /engage/flows/draft: a checked draft; AI off → 409 said; unusable → 422 said; bad description → 400. */
const st = vi.hoisted(() => ({ text: "", suppressed: false, calls: [] as Array<Record<string, unknown>> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "u1", companyId: "co1" })) }));
vi.mock("@/lib/claude", () => ({ flowDraftCoach: vi.fn(async (a: Record<string, unknown>) => { st.calls.push(a); return { text: st.text, suppressed: st.suppressed, model: "m" }; }) }));
import { NextRequest } from "next/server";
import { POST } from "../route";
const post = (body: unknown) => POST(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  st.text = JSON.stringify({ name: "After the demo", steps: [{ kind: "email", wait: 0, unit: "business_days", title: "Thanks" }] });
  st.suppressed = false;
  st.calls = [];
});

describe("flow draft route", () => {
  it("returns the checked draft; the model sees only the description", async () => {
    const r = await post({ description: "Three emails after a demo" });
    expect(r.status).toBe(200);
    expect((await r.json()).draft.steps).toEqual([{ kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Thanks" }]);
    expect(st.calls[0]).toMatchObject({ companyId: "co1" });
    expect(String(st.calls[0]!.userMessage)).toContain("Three emails after a demo");
  });
  it("AI off is a 409; an unusable answer a 422; a short description a 400", async () => {
    st.suppressed = true;
    expect((await post({ description: "Three emails after a demo" })).status).toBe(409);
    st.suppressed = false;
    st.text = "nope";
    expect((await post({ description: "Three emails after a demo" })).status).toBe(422);
    expect((await post({ description: "hi" })).status).toBe(400);
  });
});

describe("flow draft run claim (sweep 2026-12-26)", () => {
  it("the same description pressed again while the first is drafted: 409 busy, and the AI is asked once", async () => {
    expect((await post({ description: "Three emails after a demo" })).status).toBe(200);
    const key = flowDraftRunKey("u1", "Three emails after a demo");
    expect(claims.calls).toEqual([["claim", key], ["release", key]]);
    claims.held.add(key);
    const r = await post({ description: " Three emails after a demo " });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "This is still being worked on. Check again in a minute.", building: true });
    expect(st.calls).toHaveLength(1);
  });
  it("another description is not held; a refusal before the run takes no claim", async () => {
    claims.held.add(flowDraftRunKey("u1", "Three emails after a demo"));
    expect((await post({ description: "Two calls after a webinar" })).status).toBe(200);
    claims.calls = [];
    expect((await post({ description: "hi" })).status).toBe(400);
    expect(claims.calls).toEqual([]);
  });
});
