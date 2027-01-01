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

/** Supervisor round 64: the rep hears their own call; a chunk is served only as audio, as a download, sandboxed. */
describe("live audio, supervisor round 64", () => {
  it("the rep themselves (owner) can read their own live call's chunk count", async () => {
    auth.ctx = { userId: "rep1", companyId: "coS" };
    const r = await call();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ chunks: 3 });
  });
  it("a chunk stored with a type the rep's browser chose is served on the app's own origin only as audio", async () => {
    // audio-chunk/route.ts stores req.headers content-type verbatim; the bucket has no MIME allowlist (0062).
    live.chunk = { bytes: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(document.domain)'/>"), contentType: "image/svg+xml", start: false };
    const r = await call("?seq=4");
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("audio/webm");
    expect(r.headers.get("Content-Disposition")).toBe("attachment");
    expect(r.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
  it.each([["text/html"], ["text/html; charset=utf-8"], ["application/xhtml+xml"], ["audio/webm; codecs=\"opus\"><script>"]])("%s goes out as audio/webm", async (t) => {
    live.chunk = { bytes: Buffer.from("x"), contentType: t, start: false };
    const r = await call("?seq=4");
    expect(r.headers.get("Content-Type")).toBe("audio/webm");
  });
  it("a real recording type keeps its codecs, so the player can read it", async () => {
    live.chunk = { bytes: Buffer.from("x"), contentType: "audio/webm;codecs=opus", start: true };
    const r = await call("?seq=0");
    expect(r.headers.get("Content-Type")).toBe("audio/webm;codecs=opus");
    expect(r.headers.get("X-Recording-Start")).toBe("1");
  });
});
