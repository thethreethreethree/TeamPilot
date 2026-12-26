import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * readCallObjections (Phase 18, 0421): once per transcript version; objections written before the read row; no AI answer
 * records nothing (read later); an unusable answer is recorded as such; door calls skipped; never throws.
 */
vi.mock("server-only", () => ({}));
const ai = vi.hoisted(() => ({ text: "", suppressed: false, calls: 0 }));
vi.mock("@/lib/claude", () => ({ objectionReadCoach: vi.fn(async () => (ai.calls++, { text: ai.text, suppressed: ai.suppressed, provider: "x", model: "y" })) }));
vi.mock("@/lib/care/toolPrompts", () => ({ CONVERSATION_IS_DATA: "" }));
// The read's run claim (sweep 2026-12-26), as a stand-in: a key in `held` is another run's, so this run is skipped.
const claim = vi.hoisted(() => ({ keys: [] as string[], held: new Set<string>(), released: 0 }));
vi.mock("@/lib/api/aiRunClaim", () => ({
  aiRunStaleMs: (s: number) => (s + 60) * 1000,
  claimServerRun: vi.fn(async (a: { key: string }) => {
    claim.keys.push(a.key);
    return claim.held.has(a.key) ? null : async () => void claim.released++;
  }),
}));

import { readCallObjections } from "../objectionRead";

type Db = { session: Record<string, unknown> | null; lines: unknown[]; reads: unknown[]; objCount: number; inserts: Array<[string, unknown]>; objInsertCode?: string };
function fake(db: Db) {
  return {
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: db.session, error: null });
      b.range = async (f: number) => ({ data: f > 0 ? [] : db.lines, error: null });
      b.then = (res: (v: unknown) => unknown) =>
        res(t === "call_objection_reads" ? { data: db.reads, error: null } : t === "call_objections" ? { count: db.objCount, data: null, error: null } : { data: [], error: null });
      b.insert = async (rows: unknown) => {
        if (t === "call_objections" && db.objInsertCode) return { error: { code: db.objInsertCode, message: "dup" } };
        db.inserts.push([t, rows]);
        return { error: null };
      };
      return b;
    },
  } as never;
}
const LINES = [
  { speaker: "agent", text: "Hi", seq: 1, version: 2 },
  { speaker: "customer", text: "Too expensive", seq: 2, version: 2 },
];
const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales" };
let db: Db;
beforeEach(() => {
  ai.text = "";
  ai.suppressed = false;
  ai.calls = 0;
  claim.keys = [];
  claim.held.clear();
  claim.released = 0;
  db = { session: S, lines: LINES, reads: [], objCount: 0, inserts: [] };
});

describe("reading a call's objections", () => {
  it("stores the objections, then the read row, at the transcript's version", async () => {
    ai.text = JSON.stringify({ objections: [{ type: "price", line: 2, handled: false }] });
    expect(await readCallObjections("s1", fake(db))).toBe(1);
    expect(db.inserts.map(([t]) => t)).toEqual(["call_objections", "call_objection_reads"]);
    expect(db.inserts[0]![1]).toEqual([{ company_id: "co1", session_id: "s1", rep_id: "rep1", transcript_version: 2, category: "price", seq: 2, handled: false }]);
    expect(db.inserts[1]![1]).toMatchObject({ status: "read", objection_count: 1, transcript_version: 2 });
  });
  it("a version already read isn't read (or billed) again", async () => {
    db.reads = [{ id: 1 }];
    expect(await readCallObjections("s1", fake(db))).toBe(0);
    expect(ai.calls).toBe(0);
  });
  it("objections stored without their read row are finished without a second AI read", async () => {
    db.objCount = 3;
    expect(await readCallObjections("s1", fake(db))).toBe(3);
    expect(ai.calls).toBe(0);
    expect(db.inserts).toEqual([["call_objection_reads", expect.objectContaining({ status: "read", objection_count: 3 })]]);
  });
  it("no AI answer records nothing; an unusable answer is recorded as unusable", async () => {
    ai.text = "";
    expect(await readCallObjections("s1", fake(db))).toBe(0);
    expect(db.inserts).toEqual([]);
    ai.text = "sorry, I can't";
    await readCallObjections("s1", fake(db));
    expect(db.inserts).toEqual([["call_objection_reads", expect.objectContaining({ status: "unusable", objection_count: 0 })]]);
  });
  it("a door call is skipped", async () => {
    db.session = { ...S, context: "in_person" };
    expect(await readCallObjections("s1", fake(db))).toBe(0);
    expect(ai.calls).toBe(0);
  });
  it("the customer never spoke: recorded as read with none, no AI read (review 2026-12-01)", async () => {
    db.lines = [{ speaker: "agent", text: "Hello? Hello?", seq: 1, version: 1 }];
    expect(await readCallObjections("s1", fake(db))).toBe(0);
    expect(ai.calls).toBe(0);
    expect(db.inserts).toEqual([["call_objection_reads", expect.objectContaining({ status: "read", objection_count: 0 })]]);
  });
  it("not transcribed yet: nothing recorded", async () => {
    db.lines = [];
    expect(await readCallObjections("s1", fake(db))).toBe(0);
    expect(db.inserts).toEqual([]);
  });
  it("a concurrent run wrote the objections first (23505): the read row is still written", async () => {
    ai.text = JSON.stringify({ objections: [{ type: "price", line: 2, handled: false }] });
    db.objInsertCode = "23505";
    expect(await readCallObjections("s1", fake(db))).toBe(1);
    expect(db.inserts).toEqual([["call_objection_reads", expect.objectContaining({ status: "read", objection_count: 1 })]]);
  });
  it("counts a paid read for the caller's budget", async () => {
    ai.text = JSON.stringify({ objections: [] });
    let paid = 0;
    await readCallObjections("s1", fake(db), { onAiRead: () => void (paid += 1) });
    expect(paid).toBe(1);
  });
});

describe("one read of a transcript version at a time, across servers (sweep 2026-12-26)", () => {
  it("claims the call's version before the paid read and gives it back after", async () => {
    ai.text = JSON.stringify({ objections: [] });
    await readCallObjections("s1", fake(db));
    expect(claim.keys).toEqual(["objection_read:s1:2"]);
    expect(ai.calls).toBe(1);
    expect(claim.released).toBe(1);
  });
  it("a version another run is reading now is left to it: no AI read, nothing written", async () => {
    claim.held.add("objection_read:s1:2");
    ai.text = JSON.stringify({ objections: [{ type: "price", line: 2, handled: false }] });
    expect(await readCallObjections("s1", fake(db))).toBe(0);
    expect(ai.calls).toBe(0);
    expect(db.inserts).toEqual([]);
  });
  it("the claim is given back even when the AI did not answer", async () => {
    ai.text = "";
    await readCallObjections("s1", fake(db));
    expect(claim.released).toBe(1);
  });
});
