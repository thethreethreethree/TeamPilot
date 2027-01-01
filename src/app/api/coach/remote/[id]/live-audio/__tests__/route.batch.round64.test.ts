import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 64: ?batch=1&seq=N joins chunk N and the ones after it, never past the start of another recording,
 * a chunk not stored yet, 40 chunks or about 3.5 MB, and says where the next read starts; the plain ?seq=N is one chunk
 * as before. A call in any state other than active is not played; a chunk is never kept by a shared cache.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ tag: "caller" }) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const live = vi.hoisted(() => ({ trimmed: false as boolean | "fail", count: 3 as number | "fail", calls: [] as unknown[][], chunk: null as null | { bytes: Buffer; contentType: string; start: boolean }, byseq: null as null | ((n: number) => { bytes: Buffer; contentType: string; start: boolean } | null) }));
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
  readLiveChunk: vi.fn(async (...a: unknown[]) => (live.calls.push(["chunk", ...a]), live.byseq ? live.byseq(a[2] as number) : live.chunk)),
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
  live.byseq = null;
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
});

/** Supervisor round 64: the rep hears their own call; a chunk is served only as audio, as a download, sandboxed. */
const c = (n: number, start = false, size = 1) => ({ bytes: Buffer.alloc(size, n % 256), contentType: "audio/webm;codecs=opus", start });
describe("live audio batches, cross-exam round 64", () => {
  it("joins the chunks in order up to the last one stored and says where the next read starts", async () => {
    live.byseq = (n) => (n <= 11 ? c(n, n === 0) : null);
    const r = await call("?batch=1&seq=0");
    expect(r.status).toBe(200);
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(r.headers.get("X-Next-Seq")).toBe("12");
    expect(r.headers.get("X-Recording-Start")).toBe("1");
  });
  it("stops before a chunk that starts another recording", async () => {
    live.byseq = (n) => c(n, n === 0 || n === 5);
    const r = await call("?batch=1&seq=2");
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([2, 3, 4]);
    expect(r.headers.get("X-Next-Seq")).toBe("5");
    expect(r.headers.get("X-Recording-Start")).toBe("0");
    const next = await call("?batch=1&seq=5");
    expect(next.headers.get("X-Recording-Start")).toBe("1");
  });
  it("takes at most 40 chunks, and stops before the size would pass 3.5 MB", async () => {
    live.byseq = (n) => c(n);
    const r = await call("?batch=1&seq=0");
    expect(r.headers.get("X-Next-Seq")).toBe("40");
    live.byseq = (n) => c(n, false, 1_000_000);
    const big = await call("?batch=1&seq=0");
    expect(big.headers.get("X-Next-Seq")).toBe("3");
    expect((await big.arrayBuffer()).byteLength).toBe(3_000_000);
  });
  it("a plain chunk read is that one chunk, as before", async () => {
    live.byseq = (n) => c(n, n === 0);
    const r = await call("?seq=3");
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([3]);
    expect(r.headers.get("X-Next-Seq")).toBe("4");
    expect(live.calls.filter((x) => x[0] === "chunk")).toHaveLength(1);
  });
  it("a first chunk not stored is a 404, batch or not", async () => {
    live.byseq = () => null;
    expect((await call("?batch=1&seq=9")).status).toBe(404);
  });
  it.each([["reviewed"], ["ended"], ["processing"]])("a %s call is not played", async (status) => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status, agentId: "rep1" });
    live.byseq = (n) => c(n, n === 0);
    const r = await call("?batch=1&seq=0");
    expect(r.status).toBe(409);
    expect(live.calls.filter((x) => x[0] === "chunk")).toEqual([]);
  });
  it("a chunk and the count are kept by no shared cache", async () => {
    live.byseq = (n) => c(n, n === 0);
    expect((await call("?batch=1&seq=0")).headers.get("Cache-Control")).toBe("private, no-store");
    expect((await call()).headers.get("Cache-Control")).toBe("private, no-store");
  });
});
