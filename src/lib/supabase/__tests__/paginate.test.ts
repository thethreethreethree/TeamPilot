import { describe, it, expect } from "vitest";
import { fetchAllPaged, fetchAllPagedResult, fetchAllPagedIn } from "../paginate";

/**
 * Guards the 1000-row-truncation fix (Coach KPI): an unbounded read is capped at 1000 by
 * PostgREST, so KPI aggregates computed from it silently undercount past 1000 rows.
 * fetchAllPaged must return the FULL set and FAIL HONESTLY (throw), never a partial set.
 */

// An in-memory source that honours the .range(from, to) window, like PostgREST does.
function makeSource(rows: number[]) {
  return (from: number, to: number) =>
    Promise.resolve({ data: rows.slice(from, to + 1), error: null as { message: string } | null });
}

describe("fetchAllPaged", () => {
  it("fetches EVERY row across pages — past the 1000 cap (the whole point)", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i);
    const out = await fetchAllPaged<number>(makeSource(rows), { pageSize: 1000 });
    expect(out.length).toBe(2500); // not silently truncated to 1000
    expect(out[0]).toBe(0);
    expect(out[2499]).toBe(2499);
  });

  it("handles an exact page-boundary count (one extra empty page, still complete)", async () => {
    const rows = Array.from({ length: 2000 }, (_, i) => i);
    const out = await fetchAllPaged<number>(makeSource(rows), { pageSize: 1000 });
    expect(out.length).toBe(2000);
  });

  it("returns [] for an empty source", async () => {
    const out = await fetchAllPaged<number>(makeSource([]), { pageSize: 1000 });
    expect(out).toEqual([]);
  });

  it("THROWS on a read error — fails honestly, never returns a partial/empty set", async () => {
    const src = () => Promise.resolve({ data: null, error: { message: "boom" } });
    await expect(fetchAllPaged(src, { label: "team KPI sessions" })).rejects.toThrow(
      /team KPI sessions failed: boom/,
    );
  });

  it("enforces the maxRows backstop against a runaway fetch", async () => {
    const rows = Array.from({ length: 5000 }, (_, i) => i);
    await expect(
      fetchAllPaged<number>(makeSource(rows), { pageSize: 1000, maxRows: 2000 }),
    ).rejects.toThrow(/exceeded 2000/);
  });
});

describe("fetchAllPagedResult (throw → {data,error} adapter for Promise.all / §3.4 combines)", () => {
  it("success → { data: <all rows>, error: null } (paged past the cap)", async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i);
    const res = await fetchAllPagedResult<number>(makeSource(rows), { pageSize: 1000 });
    expect(res.error).toBeNull();
    expect(res.data).not.toBeNull();
    expect(res.data?.length).toBe(2500); // does NOT truncate, same as fetchAllPaged
  });

  it("a read error → { data: null, error: <Error> } — never throws, so a Promise.all sibling isn't rejected", async () => {
    const src = () => Promise.resolve({ data: null, error: { message: "boom" } });
    const res = await fetchAllPagedResult(src, { label: "readout events" });
    expect(res.data).toBeNull();
    expect(res.error).toBeInstanceOf(Error);
    expect(res.error?.message).toMatch(/readout events failed: boom/);
  });
});

// 2026-12-10: the KPI routes sent every session id in one `.in()`; past a few hundred the URL is refused.
describe("fetchAllPagedIn", () => {
  const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
  it("sends at most 100 ids a request and pages each group to its end, returning every row once", async () => {
    const sizes: number[] = [];
    const rows = await fetchAllPagedIn<{ id: string }>(
      ids,
      async (chunk, from, to) => {
        sizes.push(chunk.length);
        // Two rows per id, served in pages of 50.
        const all = chunk.flatMap((id) => [{ id }, { id }]);
        return { data: all.slice(from, to + 1), error: null };
      },
      { pageSize: 50 },
    );
    expect(Math.max(...sizes)).toBeLessThanOrEqual(100);
    expect(rows).toHaveLength(500);
    expect(new Set(rows.map((r) => r.id)).size).toBe(250);
  });
  it("throws rather than returning a partial set when any group fails", async () => {
    await expect(
      fetchAllPagedIn(ids, async (chunk) =>
        chunk[0] === "id-100" ? { data: null, error: { message: "URI too long" } } : { data: [], error: null },
      ),
    ).rejects.toThrow(/URI too long/);
  });
  it("makes no request for no ids", async () => {
    let calls = 0;
    expect(await fetchAllPagedIn([], async () => { calls++; return { data: [], error: null }; })).toEqual([]);
    expect(calls).toBe(0);
  });
});
