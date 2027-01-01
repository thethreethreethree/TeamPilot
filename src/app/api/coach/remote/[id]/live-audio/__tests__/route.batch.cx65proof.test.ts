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
describe("live audio batches at the live edge (cross-exam round 65)", () => {
  it("reading the one newest chunk does not also download eight chunks that aren't stored", async () => {
    // A listener is caught up: chunk 20 just landed, nothing after it. Every 15 s this is the read LiveListen makes.
    live.byseq = (n) => (n <= 20 ? c(n) : null);
    // The fix: the player says how many chunks it knows are stored (until), and nothing past them is read.
    const r = await call("?batch=1&seq=20&until=21");
    expect(r.headers.get("X-Next-Seq")).toBe("21");
    expect(live.calls.filter((x) => x[0] === "chunk")).toHaveLength(1);
  });
  it("without until, the first chunk after it is read alone before any fan-out (two reads, not nine)", async () => {
    live.byseq = (n) => (n <= 20 ? c(n) : null);
    const r = await call("?batch=1&seq=20");
    expect(r.headers.get("X-Next-Seq")).toBe("21");
    expect(live.calls.filter((x) => x[0] === "chunk")).toHaveLength(2);
  });
  it("until past the asked chunk still joins the chunks up to it", async () => {
    live.byseq = (n) => (n <= 30 ? c(n) : null);
    const r = await call("?batch=1&seq=20&until=25");
    expect(r.headers.get("X-Next-Seq")).toBe("25");
    expect(live.calls.filter((x) => x[0] === "chunk")).toHaveLength(5);
  });
  it("an until that is not a number above the asked chunk is ignored", async () => {
    live.byseq = (n) => (n <= 22 ? c(n) : null);
    for (const u of ["abc", "20", "-1", "9999999"]) {
      live.calls = [];
      const r = await call(`?batch=1&seq=20&until=${u}`);
      expect(r.headers.get("X-Next-Seq")).toBe("23");
    }
  });
});
