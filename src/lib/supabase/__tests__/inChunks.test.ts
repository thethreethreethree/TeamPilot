import { describe, it, expect } from "vitest";
import { countIn, readIn, fetchAllPagedInResult } from "../paginate";

const ids = Array.from({ length: 250 }, (_, i) => `id${String(i).padStart(3, "0")}`);

describe("countIn", () => {
  it("sums one count per group of at most 100 ids", async () => {
    const sizes: number[] = [];
    const r = await countIn(ids, async (c) => (sizes.push(c.length), { count: c.length * 2, error: null }));
    expect(sizes).toEqual([100, 100, 50]);
    expect(r).toEqual({ count: 500, error: null });
  });
  it("a failed group is an error, not a smaller count", async () => {
    let n = 0;
    const r = await countIn(ids, async () => (++n === 2 ? { count: null, error: { message: "boom" } } : { count: 5, error: null }));
    expect(r.error?.message).toBe("boom");
  });
});

describe("readIn", () => {
  it("merges the groups, puts them back in order and keeps the first cap rows overall", async () => {
    const r = await readIn(
      ids,
      async (c) => ({ data: c.map((id) => ({ id, at: Number(id.slice(2)) })).sort((a, b) => b.at - a.at).slice(0, 3), error: null }),
      { cap: 3, sort: (a, b) => b.at - a.at },
    );
    expect(r.data.map((x) => x.id)).toEqual(["id249", "id248", "id247"]);
  });
  it("a failed group is an error", async () => {
    const r = await readIn(ids, async () => ({ data: null, error: { message: "boom" } }), { cap: 10 });
    expect(r).toEqual({ data: [], error: { message: "boom" } });
  });
});

describe("fetchAllPagedInResult (2026-12-16)", () => {
  it("reads 450 ids 100 a request and returns every row", async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `id${i}`);
    const sizes: number[] = [];
    const r = await fetchAllPagedInResult(ids, async (chunk, from) => {
      sizes.push(chunk.length);
      return { data: from > 0 ? [] : chunk.map((id) => ({ id })), error: null };
    });
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(450);
    expect(sizes.every((n) => n <= 100)).toBe(true);
  });
  it("a failed chunk is an error result, never a partial list", async () => {
    const r = await fetchAllPagedInResult(["a", "b"], async () => ({ data: null, error: { message: "down" } }));
    expect(r.data).toBeNull();
    expect(r.error?.message).toMatch(/down/);
  });
});
