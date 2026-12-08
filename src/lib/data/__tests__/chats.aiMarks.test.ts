import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The coach's-help mark is read through the database's verdict, chat_ai_marks (0454), never the column: the column
 * reached every participant's browser, peers included, and the mark is private to its author and leaders. Who may see
 * it is decided and tested in the database (sql-harness claim 8); this pins that the website asks for the verdict,
 * marks exactly what it returns, never selects the column, and that a failed verdict hides marks without blanking the
 * thread.
 */

const state = vi.hoisted(() => ({
  selects: [] as string[],
  rpcCalls: [] as Array<{ fn: string; args: unknown }>,
  marks: { data: ["m2"] as unknown, error: null as { message: string } | null },
}));

vi.mock("@/lib/supabase/client", () => {
  const rows = ["m1", "m2", "m3"].map((id) => ({
    id, topic_id: "t1", author_id: "u1", kind: "message", body: id, media_url: null, media_type: null,
    reply_to_id: null, created_at: "2026-12-08T00:00:00Z", edited_at: null,
  }));
  const b: Record<string, unknown> = {};
  for (const m of ["from", "eq", "is", "in", "order", "maybeSingle"]) b[m] = () => b;
  b.select = (cols: string) => {
    state.selects.push(cols);
    return b;
  };
  b.range = (from: number) => ({ then: (resolve: (v: unknown) => void) => resolve({ data: from === 0 ? rows : [], error: null }) });
  (b as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
  b.rpc = async (fn: string, args: unknown) => {
    state.rpcCalls.push({ fn, args });
    return state.marks;
  };
  return { supabaseEnabled: true, createClient: () => b };
});

import { fetchMessages } from "../chats";

beforeEach(() => {
  state.selects = [];
  state.rpcCalls = [];
  state.marks = { data: ["m2"], error: null };
});

describe("fetchMessages — the AI mark comes from chat_ai_marks", () => {
  it("asks the database which marks this viewer may see, and marks exactly those", async () => {
    const msgs = await fetchMessages("t1");
    expect(state.rpcCalls).toEqual([{ fn: "chat_ai_marks", args: { p_topic_id: "t1" } }]);
    expect(msgs.map((m) => [m.id, m.aiAssisted])).toEqual([["m1", false], ["m2", true], ["m3", false]]);
  });

  it("reads the verdict whether PostgREST returns bare ids or { chat_ai_marks } rows", async () => {
    state.marks = { data: [{ chat_ai_marks: "m3" }], error: null };
    const msgs = await fetchMessages("t1");
    expect(msgs.map((m) => [m.id, m.aiAssisted])).toEqual([["m1", false], ["m2", false], ["m3", true]]);
  });

  it("never selects the ai_assisted column", async () => {
    await fetchMessages("t1");
    expect(state.selects.length).toBeGreaterThan(0);
    for (const s of state.selects) expect(s).not.toContain("ai_assisted");
  });

  it("a failed verdict hides every mark and still returns the whole thread", async () => {
    state.marks = { data: null, error: { message: "function chat_ai_marks does not exist" } };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const msgs = await fetchMessages("t1");
    expect(msgs).toHaveLength(3);
    expect(msgs.every((m) => m.aiAssisted === false)).toBe(true);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
