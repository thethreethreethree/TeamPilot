import { describe, it, expect, vi } from "vitest";
import { profileNames } from "../profileNames";

function fakeDb(opts: { fail?: boolean } = {}) {
  const chunks: string[][] = [];
  const db = {
    from: () => {
      let ids: string[] = [];
      const q = {
        select: () => q,
        in: (_c: string, v: string[]) => ((ids = v), chunks.push(v), q),
        order: () => q,
        range: async () =>
          opts.fail ? { data: null, error: { message: "boom" } } : { data: ids.map((id) => ({ id, full_name: id === "u1" ? null : `Name ${id}` })), error: null },
      };
      return q;
    },
  };
  return { db, chunks };
}

describe("profileNames", () => {
  it("reads 450 ids in groups of at most 100, never one long filter", async () => {
    const { db, chunks } = fakeDb();
    const ids = Array.from({ length: 450 }, (_, i) => `id${i}`);
    const names = await profileNames(db as never, ids, "test");
    expect(chunks.map((c) => c.length)).toEqual([100, 100, 100, 100, 50]);
    expect(names.get("id449")).toBe("Name id449");
  });
  it("dedupes ids and skips members with no name", async () => {
    const { db, chunks } = fakeDb();
    const names = await profileNames(db as never, ["u1", "u2", "u2"], "test");
    expect(chunks).toEqual([["u1", "u2"]]);
    expect([...names]).toEqual([["u2", "Name u2"]]);
  });
  it("a failed read returns no names and is logged, so callers keep their fallback", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = fakeDb({ fail: true });
    expect((await profileNames(db as never, ["u2"], "test")).size).toBe(0);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
