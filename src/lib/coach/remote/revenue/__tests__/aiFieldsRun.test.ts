import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * fillAiFields (0470). Pinned: an answer is stored only with a cited line, where the state allows one, and when it
 * differs from the AI's answer already there; every row is pinned to the company; a suppressed or unusable reply
 * stores nothing; no list is "no_fields"; a failed read is "failed" before any AI call.
 */
const st = vi.hoisted(() => ({
  set: { id: 1, fields: [{ id: "budget", name: "Budget", question: "q", type: "yes_no" }, { id: "pain", name: "Pain", question: "q", type: "text" }, { id: "seats", name: "Seats", question: "q", type: "number" }] } as unknown,
  events: [] as unknown[],
  failOn: "",
  reply: { text: "", suppressed: false },
  inserts: [] as unknown[],
  aiCalls: 0,
}));
vi.mock("server-only", () => ({}));
// No call of the deal was erased in the last 15 minutes (review round 72 checks it before the AI runs).
vi.mock("@/lib/coach/remote/revenue/dealEraseWait", async (o) => ({ ...(await o<typeof import("@/lib/coach/remote/revenue/dealEraseWait")>()), dealCallJustErased: async () => false }));
vi.mock("@/lib/claude", () => ({ aiFieldsCoach: vi.fn(async () => (st.aiCalls++, st.reply)) }));
import { fillAiFields } from "../aiFieldsRun";

const admin = {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order"]) q[m] = () => q;
    const err = st.failOn === table ? { message: "boom" } : null;
    q.maybeSingle = async () => ({ data: err ? null : st.set, error: err });
    q.range = async () => ({ data: err ? null : st.events, error: err });
    q.insert = async (rows: unknown[]) => (st.inserts.push(...rows), { error: null });
    return q;
  },
} as never;
const calls = [{ sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [{ seq: 1, speaker: "C", text: "We have budget", atMs: 1000 }, { seq: 2, speaker: "C", text: "40 seats", atMs: 2000 }] }];
const reply = (fields: unknown[]) => ({ text: JSON.stringify({ fields }), suppressed: false });
const SET = st.set;
const run = () => fillAiFields(admin, { companyId: "co1", prospectId: "d1", actorId: "u1", calls });
beforeEach(() => {
  st.set = SET;
  st.events = [];
  st.failOn = "";
  st.inserts = [];
  st.aiCalls = 0;
  st.reply = reply([{ n: 1, value: true, cites: [{ call: 1, seq: 1 }] }, { n: 2, value: "slow", cites: [] }, { n: 3, value: 40, cites: [{ call: 1, seq: 2 }] }]);
});

describe("fillAiFields", () => {
  it("stores only answers resting on a cited line, pinned to the company", async () => {
    expect(await run()).toEqual({ found: 2, of: 3, calls: 1, setId: "1" });
    expect(st.inserts).toEqual([
      { company_id: "co1", prospect_id: "d1", field_id: "budget", field_type: "yes_no", action: "ai_suggest", value: { yes: true }, cites: [{ sessionId: "s1", seq: 1, atMs: 1000 }], actor_id: "u1" },
      { company_id: "co1", prospect_id: "d1", field_id: "seats", field_type: "number", action: "ai_suggest", value: { number: 40 }, cites: [{ sessionId: "s1", seq: 2, atMs: 2000 }], actor_id: "u1" },
    ]);
  });
  it("an answer the field already has from the AI isn't stored again; a changed one is", async () => {
    st.events = [{ field_id: "budget", field_type: "yes_no", action: "ai_suggest", value: { yes: true }, cites: [], actor_id: "u1", created_at: "x" }, { field_id: "seats", field_type: "number", action: "ai_suggest", value: { number: 30 }, cites: [], actor_id: "u1", created_at: "x" }];
    await run();
    expect(st.inserts.map((r) => (r as { field_id: string }).field_id)).toEqual(["seats"]);
  });
  it("a person's value stays; the AI's answer is stored beside it as evidence", async () => {
    st.events = [{ field_id: "budget", field_type: "yes_no", action: "write", value: { yes: false }, cites: null, actor_id: "u2", created_at: "x" }];
    await run();
    expect(st.inserts.map((r) => (r as { field_id: string }).field_id)).toEqual(["budget", "seats"]);
  });
  it("suppressed or unusable stores nothing", async () => {
    st.reply = { text: "", suppressed: true };
    expect(await run()).toBe("suppressed");
    st.reply = { text: "not json", suppressed: false };
    expect(await run()).toBe("unusable");
    expect(st.inserts).toEqual([]);
  });
  it("no list, or a failed read, never calls the AI", async () => {
    st.failOn = "deal_ai_field_values";
    expect(await run()).toBe("failed");
    st.failOn = "";
    st.set = null;
    expect(await run()).toBe("no_fields");
    expect(st.aiCalls).toBe(0);
  });
  it("C-AI-27: when these calls were already read against this list, the AI isn't asked; otherwise it reads", async () => {
    const asked: string[] = [];
    expect(await fillAiFields(admin, { companyId: "co1", prospectId: "d1", actorId: "u1", calls, unchanged: async (id) => (asked.push(id), true) })).toBe("unchanged");
    expect(asked).toEqual(["1"]);
    expect(st.aiCalls).toBe(0);
    expect(st.inserts).toEqual([]);
    expect(await fillAiFields(admin, { companyId: "co1", prospectId: "d1", actorId: "u1", calls, unchanged: async () => false })).toMatchObject({ found: 2 });
    expect(st.aiCalls).toBe(1);
  });
});
