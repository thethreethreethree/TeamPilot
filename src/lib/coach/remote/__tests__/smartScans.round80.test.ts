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

describe("unreadSmartCalls per tracker (supervisor round 80)", () => {
  const rows: Row[] = [
    { id: 1, session_id: "whole", ok: false, unread_tracker_ids: null },
    { id: 2, session_id: "some", ok: false, unread_tracker_ids: ["t2", "t3"] },
    { id: 3, session_id: "fixed", ok: false, unread_tracker_ids: null },
    { id: 4, session_id: "fixed", ok: true, unread_tracker_ids: null },
    { id: 5, session_id: "broke", ok: true },
    { id: 6, session_id: "broke", ok: false, unread_tracker_ids: ["t1"] },
  ];
  it("a whole failure leaves the call out for every tracker; a partial one for the trackers it names; the newest row wins", async () => {
    const u = await unreadSmartCalls(db(rows), ["whole", "some", "fixed", "broke", "none"]);
    expect([...unreadFor(u, "t1")!].sort()).toEqual(["broke", "whole"]);
    expect([...unreadFor(u, "t2")!].sort()).toEqual(["some", "whole"]);
    expect([...unreadFor(u, "t9")!]).toEqual(["whole"]);
  });
  it("before 0627 every failed read counts as whole", async () => {
    const u = await unreadSmartCalls(db(rows, { noColumn: true }), ["whole", "some", "fixed", "broke"]);
    expect([...unreadFor(u, "t9")!].sort()).toEqual(["broke", "some", "whole"]);
  });
  it("a failed read is null, never 'read'", async () => {
    expect(await unreadSmartCalls(db(rows, { fail: true }), ["whole"])).toBeNull();
    expect(unreadFor(null, "t1")).toBeNull();
  });
  it("addUnread merges both parts; a plain set still works as whole", () => {
    const into: Set<string> & { only?: Map<string, Set<string>> } = new Set(["a"]);
    const from = Object.assign(new Set(["b"]), { only: new Map([["c", new Set(["t1"])]]) });
    addUnread(into, from);
    addUnread(into, Object.assign(new Set<string>(), { only: new Map([["c", new Set(["t2"])]]) }));
    expect([...unreadFor(into, "t1")!].sort()).toEqual(["a", "b", "c"]);
    expect([...unreadFor(into, "t2")!].sort()).toEqual(["a", "b", "c"]);
    expect([...unreadFor(into, "t3")!].sort()).toEqual(["a", "b"]);
    expect([...unreadFor(new Set(["x"]), "t1")!]).toEqual(["x"]);
  });
});
