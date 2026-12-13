import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/remote/courses/draft (C-ENAB-22 AI course builder). Pinned: managers only; the material must be
 * 200-20,000 characters; the model sees numbered paragraphs; AI off (the call's own verdict) is a 409 that says so; an
 * unusable answer is a 502; a draft is returned and nothing is written.
 */
const st = vi.hoisted(() => ({
  manager: true,
  result: { text: "", suppressed: false, provider: "deepseek", model: "m" } as { text: string; suppressed: boolean; provider: string; model: string },
  calls: [] as Array<{ companyId?: string; userMessage: string }>,
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/requireSalesCoachManager", () => ({ requireSalesCoachManager: vi.fn(async () => (st.manager ? { userId: "mgr1", companyId: "co1" } : null)) }));
vi.mock("@/lib/claude", () => ({ courseDraftCoach: vi.fn(async (a: { companyId?: string; userMessage: string }) => (st.calls.push(a), st.result)) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("no database write expected"); } }));
import { POST } from "../route";
const post = (b: unknown) => POST(new Request("http://t/x", { method: "POST", body: JSON.stringify(b) }) as never);
const SOURCE = `${"Open the call by confirming time. ".repeat(4)}\n\n${"Ask three open questions first. ".repeat(4)}`;

beforeEach(() => {
  st.manager = true;
  st.calls = [];
  st.result = { text: JSON.stringify({ title: "Discovery", summary: "", lessons: [{ title: "Open", body: "Confirm time.", from: [1] }], quiz: { questions: [{ q: "First?", choices: ["Time", "Pitch"], answer: 0, from: [1] }] } }), suppressed: false, provider: "deepseek", model: "m" };
});

describe("course draft", () => {
  it("managers only", async () => {
    st.manager = false;
    expect((await post({ source: SOURCE })).status).toBe(403);
    expect(st.calls).toEqual([]);
  });
  it("the material must be 200 to 20,000 characters", async () => {
    expect((await post({ source: "too short" })).status).toBe(400);
    expect((await post({ source: "x".repeat(20_001) })).status).toBe(400);
    expect(st.calls).toEqual([]);
  });
  it("returns the draft from numbered paragraphs, for this company", async () => {
    const r = await post({ source: SOURCE, topic: " openings " });
    expect(r.status).toBe(200);
    const { draft } = await r.json();
    expect(draft.steps.map((s: { kind: string }) => s.kind)).toEqual(["lesson", "quiz"]);
    expect(draft.steps[1].answers).toEqual([0]);
    expect(st.calls[0]!.companyId).toBe("co1");
    expect(st.calls[0]!.userMessage).toMatch(/^Focus: openings\n\nMaterial:\n\[1\] Open the call.*\n\n\[2\] Ask three/s);
  });
  it("AI off is said (409); an unusable answer is a 502", async () => {
    st.result = { ...st.result, suppressed: true };
    const off = await post({ source: SOURCE });
    expect(off.status).toBe(409);
    expect((await off.json()).error).toMatch(/AI is off/);
    st.result = { ...st.result, suppressed: false, text: "{}" };
    expect((await post({ source: SOURCE })).status).toBe(502);
  });
});
