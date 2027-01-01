import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 64: liveAudio.ts had no test (the route's tests mock it). Pinned: the count is the run from chunk 0
 * with no gap, listed under this company's and call's prefix, and a failed list throws; a chunk read says whether it
 * begins a recording, and a missing one is null; a call with an active cut counts as cut (never played live), read for
 * this company and call, and a failed read throws.
 */
const st = vi.hoisted(() => ({ names: [] as string[], listErr: null as null | { message: string }, listed: [] as string[], dl: null as null | { ok: boolean; bytes?: Buffer; contentType?: string }, asked: [] as string[], trims: new Map<string, unknown[]>(), trimArgs: [] as unknown[], trimThrow: false }));
vi.mock("server-only", () => ({}));
// Cross-exam round 66: live_listens rows, filtered as the query asks, so a dropped filter shows.
const ll = vi.hoisted(() => ({ rows: [] as Array<Record<string, string>>, inserted: [] as unknown[], err: null as null | { message: string } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const f: Array<[string, string]> = [];
      const q = {
        select: () => q,
        eq: (c: string, v: string) => (f.push([c, v]), q),
        limit: async (n: number) => ({ data: ll.err ? null : ll.rows.filter((r) => f.every(([c, v]) => r[c] === v)).slice(0, n), error: ll.err }),
        insert: async (row: unknown) => (ll.inserted.push(row), { error: ll.err }),
      };
      return q;
    },
    storage: { from: () => ({ list: async (prefix: string) => (st.listed.push(prefix), { data: st.listErr ? null : st.names.map((name) => ({ name })), error: st.listErr }) }) },
  }),
}));
vi.mock("@/lib/storage/assets", () => ({
  ASSETS_BUCKET: "assets-v1",
  downloadAssetBytes: vi.fn(async (a: { storagePath: string }) => (st.asked.push(a.storagePath), st.dl ?? { ok: false })),
}));
vi.mock("@/lib/coach/remote/trimRead", () => ({
  activeTrimsBySession: vi.fn(async (_db: unknown, co: string, ids: string[]) => {
    st.trimArgs.push([co, ids]);
    if (st.trimThrow) throw new Error("trims down");
    return st.trims;
  }),
}));
import { liveCallTrimmed, liveChunkCount, liveChunkStatus, liveListenNoted, noteLiveListen, readLiveChunk } from "../liveAudio";

const EBML = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);
beforeEach(() => {
  st.names = []; st.listErr = null; st.listed = []; st.dl = null; st.asked = []; st.trims = new Map(); st.trimArgs = []; st.trimThrow = false;
});

describe("liveAudio", () => {
  it("counts the chunks from 0 up to the first gap, under this company's and call's prefix", async () => {
    st.names = ["0.webm", "1.webm", "3.webm", "4.webm", "2x.webm"];
    expect(await liveChunkCount("co1", "s1")).toBe(2);
    expect(st.listed).toEqual(["co1/s1/chunks"]);
    st.names = ["1.webm", "2.webm"];
    expect(await liveChunkCount("co1", "s1")).toBe(0);
  });
  it("a failed list throws, never reads as no audio", async () => {
    st.listErr = { message: "down" };
    await expect(liveChunkCount("co1", "s1")).rejects.toThrow(/chunk list failed/);
  });
  it("reads a chunk with its type and whether it begins a recording; a missing one is null", async () => {
    st.dl = { ok: true, bytes: EBML, contentType: "audio/webm;codecs=opus" };
    expect(await readLiveChunk("co1", "s1", 0)).toEqual({ bytes: EBML, contentType: "audio/webm;codecs=opus", start: true });
    expect(st.asked).toEqual(["co1/s1/chunks/0.webm"]);
    st.dl = { ok: true, bytes: Buffer.from([1, 2, 3]) };
    expect(await readLiveChunk("co1", "s1", 5)).toMatchObject({ contentType: "audio/webm", start: false });
    st.dl = { ok: false };
    expect(await readLiveChunk("co1", "s1", 6)).toBeNull();
  });
  it("a call with an active cut is cut; one without is not; a failed read throws", async () => {
    expect(await liveCallTrimmed("co1", "s1")).toBe(false);
    st.trims = new Map([["s1", [{ id: 1 }]]]);
    expect(await liveCallTrimmed("co1", "s1")).toBe(true);
    st.trims = new Map([["s2", [{ id: 1 }]]]);
    expect(await liveCallTrimmed("co1", "s1")).toBe(false);
    expect(st.trimArgs.at(-1)).toEqual(["co1", ["s1"]]);
    st.trimThrow = true;
    await expect(liveCallTrimmed("co1", "s1")).rejects.toThrow();
  });
});

describe("liveChunkStatus (supervisor round 65)", () => {
  it("says there is a gap when a chunk past the first missing one is stored", async () => {
    st.names = ["0.webm", "1.webm", "3.webm"];
    expect(await liveChunkStatus("co1", "s1")).toEqual({ chunks: 2, gap: true });
    st.names = ["1.webm"];
    expect(await liveChunkStatus("co1", "s1")).toEqual({ chunks: 0, gap: true });
  });
  it("says no gap for an unbroken run, an empty call, or a name that isn't a chunk number", async () => {
    st.names = ["0.webm", "1.webm", "2.webm"];
    expect(await liveChunkStatus("co1", "s1")).toEqual({ chunks: 3, gap: false });
    st.names = [];
    expect(await liveChunkStatus("co1", "s1")).toEqual({ chunks: 0, gap: false });
    st.names = ["0.webm", "9x.webm", "notes.txt"];
    expect(await liveChunkStatus("co1", "s1")).toEqual({ chunks: 1, gap: false });
  });
  it("throws on a failed list", async () => {
    st.listErr = { message: "down" };
    await expect(liveChunkStatus("co1", "s1")).rejects.toThrow(/chunk list failed/);
  });
});

describe("live listens (cross-exam round 66)", () => {
  beforeEach(() => { ll.rows = []; ll.inserted = []; ll.err = null; });
  it("a listen counts only for its own listener, on its own call, in its own company", async () => {
    ll.rows = [{ company_id: "co1", session_id: "s1", listener_id: "mgrA", id: "1" }];
    expect(await liveListenNoted("co1", "s1", "mgrA")).toBe(true);
    expect(await liveListenNoted("co1", "s1", "mgrB")).toBe(false); // another listener's row unlocks nothing
    expect(await liveListenNoted("co2", "s1", "mgrA")).toBe(false);
    expect(await liveListenNoted("co1", "s2", "mgrA")).toBe(false);
  });
  it("a failed read throws, so nothing is played unnoted", async () => {
    ll.err = { message: "down" };
    await expect(liveListenNoted("co1", "s1", "mgrA")).rejects.toThrow(/listen read failed/);
  });
  it("a note writes the company, call, rep and listener, and throws when it can't", async () => {
    await noteLiveListen("co1", "s1", "rep1", "mgrA");
    expect(ll.inserted).toEqual([{ company_id: "co1", session_id: "s1", rep_id: "rep1", listener_id: "mgrA" }]);
    ll.err = { message: "down" };
    await expect(noteLiveListen("co1", "s1", "rep1", "mgrA")).rejects.toThrow(/listen note failed/);
  });
});
