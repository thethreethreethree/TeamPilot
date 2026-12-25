import { describe, it, expect, vi, beforeEach } from "vitest";

/** listChats — 0337 (F33.8): a saved chat that covers any call a company phrase hid from the asker is withheld (its
 *  answers quote the call); a failed hide check withholds them all, never shows them. */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/claude", () => ({ askCoachTurn: vi.fn(), followThroughCoach: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/pitchScore/readPitchScore", () => ({ readPitchScore: vi.fn(async () => null) }));
const hide = vi.hoisted(() => ({ ids: new Set<string>(), fail: false }));
const turnsRead = vi.hoisted(() => ({ fail: false }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => {
    if (hide.fail) throw new Error("boom");
    return new Set(ids.filter((i) => hide.ids.has(i)));
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "in", "contains"]) b[m] = () => b;
      b.then = (res: (v: unknown) => unknown) =>
        res({
          data:
            table === "ask_coach_chats"
              ? [
                  { id: "c1", title: "Just this call", session_ids: ["s1"], created_at: "2026-11-25T10:00:00Z" },
                  { id: "c2", title: "This and a hidden one", session_ids: ["s1", "s9"], created_at: "2026-11-24T10:00:00Z" },
                ]
              : [],
          error: table === "ask_coach_turns" && turnsRead.fail ? { message: "turns read failed" } : null,
        });
      return b;
    },
  }),
}));
import { listChats, listRecentChats } from "../askCoach";

// The asker's own client: the calls it can open (review 2026-12-14 — a chat over a call the asker can no longer open
// is withheld, as a stored brief is).
const open = vi.hoisted(() => ({ ids: new Set<string>(["s1", "s9"]) }));
const db = {
  from: () => {
    let ids: string[] = [];
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.in = (_c: string, v: string[]) => ((ids = v), b);
    b.then = (res: (v: unknown) => unknown) => res({ data: ids.filter((i) => open.ids.has(i)).map((id) => ({ id })), error: null });
    return b;
  },
} as never;

beforeEach(() => {
  open.ids = new Set(["s1", "s9"]);
  hide.ids = new Set();
  hide.fail = false;
  turnsRead.fail = false;
});

describe("listChats when the turns can't be read (sweep 2026-12-25)", () => {
  it("answers unavailable, not chats with empty turns", async () => {
    turnsRead.fail = true;
    expect(await listChats(db, "co1", "mgr", "s1")).toEqual({ available: false });
  });
  it("still lists the chats when the turns read works", async () => {
    const all = (await listChats(db, "co1", "mgr", "s1")) as { available: boolean; chats: unknown[] };
    expect(all.available).toBe(true);
    expect(all.chats.length).toBeGreaterThan(0);
  });
});

describe("listChats and hidden calls (0337)", () => {
  it("withholds a chat that covers a call hidden from the asker", async () => {
    const all = (await listChats(db, "co1", "mgr", "s1")) as { chats: Array<{ id: string }> };
    expect(all.chats.map((c) => c.id)).toEqual(["c1", "c2"]);
    hide.ids = new Set(["s9"]);
    const out = (await listChats(db, "co1", "mgr", "s1")) as { chats: Array<{ id: string }> };
    expect(out.chats.map((c) => c.id)).toEqual(["c1"]);
  });
  it("a failed hide check: unavailable, nothing shown", async () => {
    hide.fail = true;
    expect(await listChats(db, "co1", "mgr", "s1")).toEqual({ available: false });
  });
});

describe("listRecentChats (C-AI-28)", () => {
  it("lists the asker's chats, titles only, withholding any that cover a hidden call; a failed check shows none", async () => {
    const all = await listRecentChats(db, "co1", "mgr");
    expect(all).toEqual({ available: true, chats: [
      { id: "c1", title: "Just this call", sessionIds: ["s1"], createdAt: "2026-11-25T10:00:00Z" },
      { id: "c2", title: "This and a hidden one", sessionIds: ["s1", "s9"], createdAt: "2026-11-24T10:00:00Z" },
    ] });
    hide.ids = new Set(["s9"]);
    expect(((await listRecentChats(db, "co1", "mgr")) as { chats: Array<{ id: string }> }).chats.map((c) => c.id)).toEqual(["c1"]);
    hide.fail = true;
    expect(await listRecentChats(db, "co1", "mgr")).toEqual({ available: false });
  });
});

describe("saved chats need every call to still be open to the asker (2026-12-14)", () => {
  it("a chat over a call the asker can no longer open is withheld from the call view and the recent list", async () => {
    open.ids = new Set(["s1"]); // s9 moved out of this manager's tree
    expect(((await listChats(db, "co1", "mgr", "s1")) as { chats: Array<{ id: string }> }).chats.map((c) => c.id)).toEqual(["c1"]);
    expect(((await listRecentChats(db, "co1", "mgr")) as { chats: Array<{ id: string }> }).chats.map((c) => c.id)).toEqual(["c1"]);
  });
});

