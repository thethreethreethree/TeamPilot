import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * reviewPlaybook (0373). Pinned (C-AI-27, 2026-12-13): a read identical to the one already standing isn't filed again
 * (each agent run used to add the same row); `unchanged` skips the AI; `found` counts elements with evidence.
 */
const st = vi.hoisted(() => ({ notes: [] as unknown[], inserts: [] as unknown[], aiCalls: 0, reply: { text: "", suppressed: false } }));
vi.mock("server-only", () => ({}));
// No call of the deal was erased in the last 15 minutes (review round 72 checks it before the AI runs).
vi.mock("@/lib/coach/remote/revenue/dealEraseWait", async (o) => ({ ...(await o<typeof import("@/lib/coach/remote/revenue/dealEraseWait")>()), dealCallJustErased: async () => false }));
vi.mock("@/lib/claude", () => ({ dealReviewCoach: vi.fn(async () => (st.aiCalls++, st.reply)) }));
import { reviewPlaybook } from "../playbookReview";

const elements = [{ letter: "M", name: "Metrics", question: "q" }, { letter: "E", name: "Buyer", question: "q" }];
const admin = {
  from: (t: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) q[m] = () => q;
    q.limit = async () => ({ data: t === "deal_playbooks_current" ? [{ id: 7, key: "k", name: "MEDDIC", elements, deal_type: null }] : [], error: null });
    q.range = async () => ({ data: st.notes, error: null });
    q.insert = async (rows: unknown[]) => (st.inserts.push(...rows), { error: null });
    return q;
  },
} as never;
const calls = [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [{ seq: 1, speaker: "C", text: "Save 20%", atMs: 1000 }] }];
const run = (unchanged?: (id: string) => Promise<boolean>) => reviewPlaybook(admin, { companyId: "co1", prospectId: "d1", actorId: "u1", calls, unchanged });
beforeEach(() => {
  st.notes = [];
  st.inserts = [];
  st.aiCalls = 0;
  st.reply = { text: JSON.stringify({ elements: [{ n: 1, answer: "20% saving", cites: [{ call: 1, seq: 1 }] }, { n: 2, answer: "", cites: [] }] }), suppressed: false };
});

describe("reviewPlaybook", () => {
  it("files a cited read once; the same read again files nothing but still counts as found", async () => {
    expect(await run()).toEqual({ found: 1, of: 2, calls: 1, playbookId: "7" });
    expect(st.inserts).toHaveLength(1);
    // As jsonb returns it: keys reordered (shorter first).
    st.notes = [{ id: 1, element: 0, action: "ai_suggest", note: null, ai: { cites: [{ seq: 1, atMs: 1000, sessionId: "s1" }], answer: "20% saving" }, actor_id: "u1", created_at: "x" }];
    st.inserts = [];
    expect(await run()).toEqual({ found: 1, of: 2, calls: 1, playbookId: "7" });
    expect(st.inserts).toEqual([]);
  });
  it("a changed read is filed", async () => {
    st.notes = [{ id: 1, element: 0, action: "ai_suggest", note: null, ai: { answer: "10% saving", cites: [{ sessionId: "s1", seq: 1, atMs: 1000 }] }, actor_id: "u1", created_at: "x" }];
    await run();
    expect(st.inserts).toHaveLength(1);
  });
  it("unchanged (asked with the playbook's id) skips the AI and files nothing", async () => {
    const asked: string[] = [];
    expect(await run(async (id) => (asked.push(id), true))).toBe("unchanged");
    expect(asked).toEqual(["7"]);
    expect(st.aiCalls).toBe(0);
    expect(st.inserts).toEqual([]);
  });
});
