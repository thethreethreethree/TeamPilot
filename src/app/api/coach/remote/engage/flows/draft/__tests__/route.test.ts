import { describe, it, expect, vi, beforeEach } from "vitest";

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
