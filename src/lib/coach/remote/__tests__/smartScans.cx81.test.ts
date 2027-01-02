import { describe, it, expect } from "vitest";
import { addUnread, unreadFor, unreadSmartCalls } from "../smartScans";

/**
 * Supervisor round 80: the calls a smart tracker never heard, per tracker (0627). A failed read naming trackers leaves the
 * call out for those only; one naming none, for every smart tracker; the newest row wins; before 0627 every failed read
 * counts as whole.
 */
type Row = { id: number; session_id: string; ok: boolean; unread_tracker_ids?: string[] | null };
const db = (rows: Row[], opts: { noColumn?: boolean; fail?: boolean } = {}) => ({
  from: () => {
    let cols = "";
    const q: Record<string, unknown> = {};
    q.select = (c: string) => ((cols = c), q);
    for (const m of ["in", "order"]) q[m] = () => q;
    q.range = async (from: number) => {
      if (opts.fail) return { data: null, error: { message: "scans down", code: "57014" } };
      if (opts.noColumn && cols.includes("unread_tracker_ids")) return { data: null, error: { message: 'column smart_tracker_scans.unread_tracker_ids does not exist', code: "42703" } };
      return { data: from > 0 ? [] : rows.map((r) => (cols.includes("unread_tracker_ids") ? r : { id: r.id, session_id: r.session_id, ok: r.ok })), error: null };
    };
    return q;
  },
}) as never;

describe("cross-exam 81: newest row per session decides", () => {
  const S = (u: Awaited<ReturnType<typeof unreadSmartCalls>>, t: string, s: string) => !!unreadFor(u, t)?.has(s);
  it("older partial, newer whole (a cut-off rescan's pending row): unread for every tracker", async () => {
    const u = await unreadSmartCalls(db([{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["t1"] }, { id: 2, session_id: "s1", ok: false }]), ["s1"]);
    expect(S(u, "t1", "s1")).toBe(true);
    expect(S(u, "t2", "s1")).toBe(true);
  });
  it("older whole, newer partial: only the named tracker", async () => {
    const u = await unreadSmartCalls(db([{ id: 2, session_id: "s1", ok: false, unread_tracker_ids: ["t1"] }, { id: 1, session_id: "s1", ok: false }]), ["s1"]);
    expect(S(u, "t1", "s1")).toBe(true);
    expect(S(u, "t2", "s1")).toBe(false);
  });
  it("older partial, newer ok: read for all", async () => {
    const u = await unreadSmartCalls(db([{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["t1"] }, { id: 9, session_id: "s1", ok: true }]), ["s1"]);
    expect(S(u, "t1", "s1")).toBe(false);
  });
  it("ok=false with an empty id list is whole, not 'read for all'", async () => {
    const u = await unreadSmartCalls(db([{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: [] }]), ["s1"]);
    expect(S(u, "t9", "s1")).toBe(true);
  });
  it("ids compared as strings; sessions don't bleed into each other", async () => {
    const u = await unreadSmartCalls(db([{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["t1"] }, { id: 2, session_id: "s2", ok: false }]), ["s1", "s2"]);
    expect(S(u, "t1", "s1")).toBe(true);
    expect(S(u, "t2", "s1")).toBe(false);
    expect(S(u, "t2", "s2")).toBe(true);
  });
  it("0627 absent: a partial row reads as whole (conservative)", async () => {
    const u = await unreadSmartCalls(db([{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["t1"] }], { noColumn: true }), ["s1"]);
    expect(S(u, "t2", "s1")).toBe(true);
  });
  it("addUnread merges whole and partial; unreadFor never mutates its input", async () => {
    const a = await unreadSmartCalls(db([{ id: 1, session_id: "s1", ok: false, unread_tracker_ids: ["t1"] }]), ["s1"]);
    const b = await unreadSmartCalls(db([{ id: 1, session_id: "s2", ok: false }]), ["s2"]);
    const into = addUnread(addUnread(new Set() as never, a!), b!);
    expect(S(into, "t1", "s1")).toBe(true);
    expect(S(into, "t2", "s1")).toBe(false);
    expect(S(into, "t2", "s2")).toBe(true);
    unreadFor(into, "t1");
    expect(into.has("s1")).toBe(false);
  });
});
