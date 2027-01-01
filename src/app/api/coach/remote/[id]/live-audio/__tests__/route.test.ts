import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/:id/live-audio (C-CI-34, 2026-12-26). Pins: a call the caller's own read cannot open is a 404,
 * as is a door or meeting call; an ended call is a 409; a call with a cut, or whose cuts could not be read, is not played;
 * the count and the chunk come from the session's own company and id; a chunk that begins a recording says so.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ tag: "caller" }) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const live = vi.hoisted(() => ({ trimmed: false as boolean | "fail", count: 3 as number | "fail", calls: [] as unknown[][], chunk: null as null | { bytes: Buffer; contentType: string; start: boolean } }));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  // Supervisor round 65: the route reads the count and the gap together; here it is the count this file mocks, no gap.
  liveChunkStatus: vi.fn(async (...a: unknown[]) => ({ chunks: await (await import("@/lib/coach/remote/liveAudio")).liveChunkCount(...(a as [string, string])), gap: false })),
  liveListenNoted: vi.fn(async () => true),
  noteLiveListen: vi.fn(async () => {}),
  liveCallTrimmed: vi.fn(async (...a: unknown[]) => {
    live.calls.push(["trimmed", ...a]);
    if (live.trimmed === "fail") throw new Error("boom");
    return live.trimmed;
  }),
  liveChunkCount: vi.fn(async (...a: unknown[]) => {
    live.calls.push(["count", ...a]);
    if (live.count === "fail") throw new Error("boom");
    return live.count;
  }),
  readLiveChunk: vi.fn(async (...a: unknown[]) => (live.calls.push(["chunk", ...a]), live.chunk)),
}));

import { getSession } from "@/lib/data/salesCoach";
import { GET } from "../route";

const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const call = (q = "") => {
  const req = new Request(`http://t/api/coach/remote/s1/live-audio${q}`) as unknown as Request & { nextUrl: URL };
  req.nextUrl = new URL(req.url);
  return GET(req as never, { params: Promise.resolve({ id: "s1" }) });
};

beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  live.trimmed = false;
  live.count = 3;
  live.calls = [];
  live.chunk = null;
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
});

describe("live-audio route", () => {
  it("signed out: 401", async () => {
    auth.ctx = null;
    expect((await call()).status).toBe(401);
  });
  it("a call the caller's own read can't open is a 404, read with the caller's client", async () => {
    mock(getSession).mockResolvedValue(null);
    const r = await call();
    expect(r.status).toBe(404);
    expect(mock(getSession).mock.calls[0]).toEqual(["s1", { tag: "caller" }]);
    expect(live.calls).toEqual([]);
  });
  it("a door or meeting call is not a remote call: 404", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "door", status: "active", agentId: "rep1" });
    expect((await call()).status).toBe(404);
    expect(live.calls).toEqual([]);
  });
  it("an ended call: 409 with a sentence, and no audio read", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "video", status: "ended", agentId: "rep1" });
    const r = await call("?seq=0");
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ ended: true, error: expect.stringMatching(/has ended/) });
    expect(live.calls).toEqual([]);
  });
  it("a call with a cut is not played live", async () => {
    live.trimmed = true;
    const r = await call("?seq=0");
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ withheld: true });
    expect(live.calls.map((c) => c[0])).toEqual(["trimmed"]);
  });
  it("cuts that could not be read: 503, nothing played", async () => {
    live.trimmed = "fail";
    const r = await call("?seq=0");
    expect(r.status).toBe(503);
    expect(live.calls.map((c) => c[0])).toEqual(["trimmed"]);
  });
  it("no seq: the count of the session's own company and id", async () => {
    const r = await call();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ chunks: 3 });
    expect(live.calls).toContainEqual(["count", "coS", "s1"]);
    expect(r.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("a count that failed: 503", async () => {
    live.count = "fail";
    expect((await call()).status).toBe(503);
  });
  it("a chunk: its bytes and type, and whether it starts a recording", async () => {
    live.chunk = { bytes: Buffer.from([1, 2, 3]), contentType: "audio/webm;codecs=opus", start: true };
    const r = await call("?seq=4");
    expect(r.status).toBe(200);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(r.headers.get("Content-Type")).toBe("audio/webm;codecs=opus");
    expect(r.headers.get("X-Recording-Start")).toBe("1");
    expect(live.calls).toContainEqual(["chunk", "coS", "s1", 4]);
  });
  it("a continuation chunk says it does not start a recording", async () => {
    live.chunk = { bytes: Buffer.from([9]), contentType: "audio/webm", start: false };
    expect((await call("?seq=5")).headers.get("X-Recording-Start")).toBe("0");
  });
  it("a chunk not stored yet: 404", async () => {
    expect((await call("?seq=7")).status).toBe(404);
  });
  it("a malformed seq: 400, nothing read", async () => {
    for (const q of ["?seq=-1", "?seq=1.5", "?seq=abc", "?seq=", "?seq=1e3", "?seq=200000"]) {
      live.calls = [];
      expect((await call(q)).status, q).toBe(400);
      expect(live.calls.filter((c) => c[0] === "chunk"), q).toEqual([]);
    }
  });
});
