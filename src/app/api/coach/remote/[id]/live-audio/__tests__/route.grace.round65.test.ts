import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Supervisor round 65: for 3 minutes after a call ends its stored audio is still served, so a listener hears the last
 * seconds, and the count says it ended; after that, or with no end time, it is a 409. A new listen can't start once it
 * has ended. The count says when a chunk past the first missing one is stored.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "coS" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ tag: "caller" }) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const live = vi.hoisted(() => ({ status: { chunks: 3, gap: false }, noted: [] as unknown[] }));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  liveChunkStatus: vi.fn(async () => live.status),
  liveChunkCount: vi.fn(async () => live.status.chunks),
  liveListenNoted: vi.fn(async () => true),
  noteLiveListen: vi.fn(async (...a: unknown[]) => { live.noted.push(a); }),
  noteLiveListenIfNone: vi.fn(async (...a: unknown[]) => { live.noted.push(a); }),
  liveCallTrimmed: vi.fn(async () => false),
  readLiveChunk: vi.fn(async (_c: string, _s: string, seq: number) => ({ bytes: Buffer.from([seq]), contentType: "audio/webm", start: seq === 0 })),
}));

import { getSession } from "@/lib/data/salesCoach";
import { GET, POST } from "../route";

const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const req = (q = "", method = "GET") => {
  const r = new Request(`http://t/api/coach/remote/s1/live-audio${q}`, { method }) as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};
const params = { params: Promise.resolve({ id: "s1" }) };
const ended = (msAgo: number | null) =>
  mock(getSession).mockResolvedValue({
    id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1",
    endedAt: msAgo === null ? null : new Date(Date.now() - msAgo).toISOString(),
  });

beforeEach(() => {
  live.status = { chunks: 3, gap: false };
  live.noted = [];
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
});

describe("live-audio: the end of a call", () => {
  it("a live call's count carries no ended flag", async () => {
    const r = await GET(req(), params);
    expect(await r.json()).toEqual({ chunks: 3 });
  });
  it("within 3 minutes of the end, the count says it ended, with the sentence", async () => {
    ended(60_000);
    const r = await GET(req(), params);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ chunks: 3, ended: true, line: "The call has ended. Its recording plays on this page once it is saved." });
  });
  it("within 3 minutes of the end, a chunk is still served", async () => {
    ended(170_000);
    const r = await GET(req("?seq=2"), params);
    expect(r.status).toBe(200);
    expect(Buffer.from(await r.arrayBuffer())).toEqual(Buffer.from([2]));
  });
  it("more than 3 minutes after the end it is a 409, count and chunk alike", async () => {
    ended(190_000);
    expect((await GET(req(), params)).status).toBe(409);
    expect((await GET(req("?seq=2"), params)).status).toBe(409);
  });
  it("an ended call with no end time is a 409", async () => {
    ended(null);
    expect((await GET(req(), params)).status).toBe(409);
  });
  it("an end time far in the future (a wrong clock) is not read as a grace", async () => {
    ended(-120_000);
    expect((await GET(req(), params)).status).toBe(409);
  });
  it("a new listen can't start once the call has ended, even within the grace, and nothing is noted", async () => {
    ended(10_000);
    const r = await POST(req("", "POST"), params);
    expect(r.status).toBe(409);
    expect(live.noted).toEqual([]);
  });
  it("the count says when a chunk past the first missing one is stored", async () => {
    live.status = { chunks: 2, gap: true };
    expect(await (await GET(req(), params)).json()).toEqual({ chunks: 2, gap: true });
  });
});
