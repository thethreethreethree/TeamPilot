import { describe, it, expect, vi, beforeEach } from "vitest";

/** The one verdict on whether a reader may see a stored brief (§2.2): no call hidden, every call openable; failures throw. */
const st = vi.hoisted(() => ({ hidden: new Set<string>(), open: new Set<string>(), fail: false, inCalls: [] as string[][] }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async (_a: unknown, ids: string[]) => new Set(ids.filter((i) => st.hidden.has(i)))) }));
import { briefVerdicts, notOpenableBy } from "../briefAccess";

const db = {
  from: () => ({
    select: () => ({
      in: async (_c: string, ids: string[]) => (st.inCalls.push(ids), st.fail ? { data: null, error: { message: "boom" } } : { data: ids.filter((i) => st.open.has(i)).map((id) => ({ id })), error: null }),
    }),
  }),
} as never;
beforeEach(() => {
  st.hidden = new Set();
  st.open = new Set(["s1", "s2", "s3"]);
  st.fail = false;
  st.inCalls = [];
});

describe("briefVerdicts", () => {
  it("allows a brief whose calls are all openable and none hidden", async () => {
    expect(await briefVerdicts(db, db, "u", [["s1", "s2"], ["s3"]])).toEqual([true, true]);
  });
  it("refuses a brief with a call hidden from the reader, and only that brief", async () => {
    st.hidden = new Set(["s2"]);
    expect(await briefVerdicts(db, db, "u", [["s1", "s2"], ["s3"]])).toEqual([false, true]);
  });
  it("refuses a brief with a call the reader can't open", async () => {
    st.open = new Set(["s1"]);
    expect(await briefVerdicts(db, db, "u", [["s1", "s2"], ["s1"]])).toEqual([false, true]);
  });
  it("reads the calls in chunks of 150", async () => {
    const ids = Array.from({ length: 151 }, (_, i) => `x${i}`);
    st.open = new Set(ids);
    expect(await briefVerdicts(db, db, "u", [ids])).toEqual([true]);
    expect(st.inCalls.map((c) => c.length)).toEqual([150, 1]);
  });
  it("a failed read throws rather than allowing", async () => {
    st.fail = true;
    await expect(briefVerdicts(db, db, "u", [["s1"]])).rejects.toThrow(/boom/);
  });
});

describe("notOpenableBy (review 2026-12-20)", () => {
  it("names each call hidden from the reader or outside what they can open, and only those", async () => {
    st.hidden = new Set(["s2"]);
    st.open = new Set(["s1", "s2"]);
    expect([...(await notOpenableBy(db, db, "u", ["s1", "s2", "s-old-rep", "s1"]))].sort()).toEqual(["s-old-rep", "s2"]);
  });
  it("no calls is no read", async () => {
    expect((await notOpenableBy(db, db, "u", [])).size).toBe(0);
    expect(st.inCalls).toEqual([]);
  });
});
