import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-AI-32: searching saved chats. Pinned: a title match and an answer match are both listed, newest first, once each;
 * the owner filter is on the chats read (a turn matched in another person's chat never lists it); a hidden call still
 * withholds its chat; any failed read is "unavailable", never an empty result; LIKE wildcards are matched literally.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ askCoachTurn: vi.fn(), followThroughCoach: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/pitchScore/readPitchScore", () => ({ readPitchScore: vi.fn(async () => null) }));
const st = vi.hoisted(() => ({ hidden: new Set<string>(), failTable: "" as string, calls: [] as Array<{ table: string; ops: Array<[string, unknown[]]> }>, allTurns: false, manyTurns: false }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => new Set(ids.filter((i) => st.hidden.has(i)))) }));
const CHATS = [
  { id: "t1", title: "Budget questions", session_ids: ["s1"], created_at: "2026-12-01T00:00:00Z", owner_id: "me" },
  { id: "a1", title: "Next steps", session_ids: ["s2"], created_at: "2026-12-05T00:00:00Z", owner_id: "me" },
  { id: "x1", title: "Someone else", session_ids: ["s3"], created_at: "2026-12-06T00:00:00Z", owner_id: "other" },
];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const ops: Array<[string, unknown[]]> = [];
      st.calls.push({ table, ops });
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "in", "ilike", "contains"]) b[m] = (...a: unknown[]) => (ops.push([m, a]), b);
      // Paged reads (review 2026-12-20): the first page answers, the next is empty.
      b.range = (...a: unknown[]) => (ops.push(["range", a]), (a[0] as number) > 0 ? Promise.resolve({ data: [], error: null }) : b);
      b.then = (res: (v: unknown) => unknown) => {
        if (st.failTable === table) return res({ data: null, error: { message: "boom" } });
        const has = (m: string) => ops.find((o) => o[0] === m)?.[1];
        if (table === "ask_coach_turns" && st.manyTurns) {
          const rows = [...Array.from({ length: 600 }, () => ({ chat_id: "t1" })), { chat_id: "a1" }];
          return res({ data: rows.slice(0, (has("limit")?.[0] as number) ?? 1000), error: null });
        }
        if (table === "ask_coach_turns" && st.allTurns) return res({ data: ((has("in")?.[1] as string[]) ?? []).map((chat_id) => ({ chat_id })), error: null });
        if (table === "ask_coach_turns") return res({ data: [{ chat_id: "a1" }, { chat_id: "x1" }, { chat_id: "a1" }], error: null });
        let rows = CHATS.filter((c) => c.owner_id === (ops.find((o) => o[0] === "eq" && o[1][0] === "owner_id")?.[1][1]));
        const ids = has("in")?.[1] as string[] | undefined;
        if (ids) rows = rows.filter((c) => ids.includes(c.id));
        if (has("ilike")) rows = rows.filter((c) => c.title.toLowerCase().includes("budget"));
        return res({ data: rows, error: null });
      };
      return b;
    },
  }),
}));
import { likeTerm, listRecentChats } from "../askCoach";

// The asker's own client: every call here is still open to them.
const db = {
  from: () => {
    let ids: string[] = [];
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.in = (_c: string, v: string[]) => ((ids = v), b);
    b.then = (res: (v: unknown) => unknown) => res({ data: ids.map((id) => ({ id })), error: null });
    return b;
  },
} as never;

beforeEach(() => {
  st.hidden = new Set();
  st.failTable = "";
  st.calls = [];
  st.allTurns = false;
  st.manyTurns = false;
});

describe("listRecentChats search (C-AI-32)", () => {
  it("lists title and answer matches newest first, once each, only the asker's own", async () => {
    const r = (await listRecentChats(db, "co1", "me", "budget")) as { available: true; chats: Array<{ id: string }> };
    expect(r.available).toBe(true);
    expect(r.chats.map((c) => c.id)).toEqual(["a1", "t1"]);
    const chatReads = st.calls.filter((c) => c.table === "ask_coach_chats");
    for (const c of chatReads) expect(c.ops).toContainEqual(["eq", ["owner_id", "me"]]);
    expect(st.calls.find((c) => c.table === "ask_coach_turns")!.ops).toContainEqual(["eq", ["company_id", "co1"]]);
  });
  it("a hidden call still withholds its chat; a failed read is unavailable, not empty", async () => {
    st.hidden = new Set(["s2"]);
    expect(((await listRecentChats(db, "co1", "me", "budget")) as { chats: Array<{ id: string }> }).chats.map((c) => c.id)).toEqual(["t1"]);
    for (const t of ["ask_coach_turns", "ask_coach_chats"]) {
      st.failTable = t;
      expect(await listRecentChats(db, "co1", "me", "budget")).toEqual({ available: false });
    }
  });
  it("a common word with hundreds of matching lines still finds the newest matching chat (review 2026-12-20)", async () => {
    st.manyTurns = true;
    const r = (await listRecentChats(db, "co1", "me", "budget")) as { available: true; chats: Array<{ id: string }> };
    expect(r.chats.map((c) => c.id)).toEqual(["a1", "t1"]);
  });
  it("wildcards in the words are matched literally", () => {
    expect(likeTerm("50% off_now\\x")).toBe("%50\\% off\\_now\\\\x%");
  });
  it("searches only the asker's own chats' turns, so colleagues' newer matches cannot crowd them out (2026-12-14)", async () => {
    await listRecentChats(db, "co1", "me", "budget");
    const turnRead = st.calls.find((c) => c.table === "ask_coach_turns")!;
    const inOp = turnRead.ops.find((o) => o[0] === "in");
    expect(inOp?.[1][0]).toBe("chat_id");
    expect(inOp?.[1][1]).toEqual(expect.arrayContaining(["t1", "a1"]));
    expect(inOp?.[1][1]).not.toContain("x1");
  });
  it("many matching chats ask for only the newest 30 by id, never the whole list in one request (review 2026-12-20)", async () => {
    const extra = Array.from({ length: 400 }, (_, n) => ({ id: `m${String(n).padStart(3, "0")}`, title: "Talk", session_ids: [], created_at: `2026-11-${String(1 + (n % 28)).padStart(2, "0")}T00:00:00Z`, owner_id: "me" }));
    CHATS.push(...extra);
    st.allTurns = true;
    try {
      const r = (await listRecentChats(db, "co1", "me", "talk")) as { available: true; chats: Array<{ id: string }> };
      expect(r.available).toBe(true);
      const byTurn = st.calls.filter((c) => c.table === "ask_coach_chats").find((c) => c.ops.some((o) => o[0] === "in" && o[1][0] === "id"))!;
      const ids = byTurn.ops.find((o) => o[0] === "in" && o[1][0] === "id")![1][1] as string[];
      expect(ids).toHaveLength(30);
      expect(ids.slice(0, 3)).toEqual(["t1", "a1", "m000"]); // the asker's chats in the order read, newest first
    } finally {
      CHATS.splice(3);
    }
  });
});
