import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Review round 64: a live listen the rep could not see. Starting to listen (POST) puts it on the call's record for its
 * rep; audio (GET) is served to anyone but the rep only once that is there, and nothing is played when it can't be
 * checked or written.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ tag: "caller" }) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
const live = vi.hoisted(() => ({
  trimmed: false as boolean,
  noted: true as boolean | "fail",
  write: "ok" as "ok" | "fail",
  calls: [] as unknown[][],
}));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  // Supervisor round 65: the route reads the count and the gap together; here it is the count this file mocks, no gap.
  liveChunkStatus: vi.fn(async (...a: unknown[]) => ({ chunks: await (await import("@/lib/coach/remote/liveAudio")).liveChunkCount(...(a as [string, string])), gap: false })),
  liveCallTrimmed: vi.fn(async () => live.trimmed),
  liveChunkCount: vi.fn(async (...a: unknown[]) => (live.calls.push(["count", ...a]), 2)),
  readLiveChunk: vi.fn(async () => null),
  liveListenNoted: vi.fn(async (...a: unknown[]) => {
    live.calls.push(["noted", ...a]);
    if (live.noted === "fail") throw new Error("boom");
    return live.noted;
  }),
  noteLiveListen: vi.fn(async (...a: unknown[]) => {
    live.calls.push(["note", ...a]);
    if (live.write === "fail") throw new Error("boom");
  }),
  // GET writes only if still none (cross-exam round 67 F5).
  noteLiveListenIfNone: vi.fn(async (...a: unknown[]) => {
    live.calls.push(["noteIfNone", ...a]);
    if (live.write === "fail") throw new Error("boom");
  }),
}));

import { getSession } from "@/lib/data/salesCoach";
import { GET, POST } from "../route";

const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const req = (method = "GET") => {
  const r = new Request("http://t/api/coach/remote/s1/live-audio", { method }) as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};
const P = { params: Promise.resolve({ id: "s1" }) };

beforeEach(() => {
  auth.ctx = { userId: "mgr1", companyId: "co1" };
  live.trimmed = false;
  live.noted = true;
  live.write = "ok";
  live.calls = [];
  mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
});

describe("starting to listen (POST)", () => {
  it("a manager's start is put on the call's record: its company, call, rep and listener", async () => {
    const r = await POST(req("POST"), P);
    expect(r.status).toBe(201);
    expect(live.calls).toEqual([["note", "coS", "s1", "rep1", "mgr1"]]);
  });
  it("the rep's own call writes nothing", async () => {
    auth.ctx = { userId: "rep1", companyId: "co1" };
    const r = await POST(req("POST"), P);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ noted: false });
    expect(live.calls).toEqual([]);
  });
  it("an ended call, a cut call or a call the caller can't open writes nothing", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1" });
    expect((await POST(req("POST"), P)).status).toBe(409);
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" });
    live.trimmed = true;
    expect((await POST(req("POST"), P)).status).toBe(403);
    mock(getSession).mockResolvedValue(null);
    expect((await POST(req("POST"), P)).status).toBe(404);
    auth.ctx = null;
    expect((await POST(req("POST"), P)).status).toBe(401);
    expect(live.calls).toEqual([]);
  });
  it("a start that couldn't be written is a 503 that says the call isn't played without it", async () => {
    live.write = "fail";
    const r = await POST(req("POST"), P);
    expect(r.status).toBe(503);
    expect(((await r.json()) as { error: string }).error).toMatch(/isn't played without that/);
  });
});

describe("audio only once the start is on the record (GET)", () => {
  // Supervisor round 66: a page opened before the start request existed never sends it; its listen is written here,
  // before any audio is read, rather than refused with a sentence telling it to press a Listen that sends nothing new.
  it("a manager with no start on the record (a page from before the update) has it written first, then hears the call", async () => {
    live.noted = false;
    const r = await GET(req(), P);
    expect(r.status).toBe(200);
    expect(live.calls).toEqual([["noted", "coS", "s1", "mgr1"], ["noteIfNone", "coS", "s1", "rep1", "mgr1"], ["count", "coS", "s1"]]);
  });
  it("a start that can't be written there plays nothing", async () => {
    live.noted = false;
    live.write = "fail";
    const r = await GET(req(), P);
    expect(r.status).toBe(503);
    expect(live.calls.map((c) => c[0])).toEqual(["noted", "noteIfNone"]);
  });
  it("after the call has ended, no new listen starts there, even in the last minutes still served", async () => {
    live.noted = false;
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1", endedAt: new Date(Date.now() - 30_000).toISOString() });
    const r = await GET(req(), P);
    expect(r.status).toBe(409);
    expect(live.calls.map((c) => c[0])).toEqual(["noted"]);
  });
  it("a listener already on the record keeps hearing the last minutes after the end", async () => {
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "coS", context: "phone", status: "ended", agentId: "rep1", endedAt: new Date(Date.now() - 30_000).toISOString() });
    const r = await GET(req(), P);
    expect(r.status).toBe(200);
    expect(live.calls.map((c) => c[0])).toEqual(["noted", "count"]);
  });
  it("a manager whose start is on the record hears the call", async () => {
    const r = await GET(req(), P);
    expect(r.status).toBe(200);
    expect(live.calls.map((c) => c[0])).toEqual(["noted", "count"]);
  });
  it("a check that fails plays nothing", async () => {
    live.noted = "fail";
    const r = await GET(req(), P);
    expect(r.status).toBe(503);
    expect(live.calls.map((c) => c[0])).toEqual(["noted"]);
  });
  it("the rep's own call is not checked", async () => {
    auth.ctx = { userId: "rep1", companyId: "co1" };
    const r = await GET(req(), P);
    expect(r.status).toBe(200);
    expect(live.calls.map((c) => c[0])).toEqual(["count"]);
  });
});
