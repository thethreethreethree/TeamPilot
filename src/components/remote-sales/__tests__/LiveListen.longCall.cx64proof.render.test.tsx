// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";

/**
 * cx64 F1: the player and the REAL live-audio route (its real rate limit: 300 a minute) together. A call 100 minutes in has
 * 400 chunks; the player reads every one of them from chunk 0 before it plays, so the route's limit refuses it part way
 * and listening stops with "Too many requests" — every time, since "Listen again" starts from chunk 0 again.
 */
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ tag: "caller" }) }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn(async () => ({ id: "s1", companyId: "co1", context: "phone", status: "active", agentId: "rep1" })) }));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  // Supervisor round 65: the route reads the count and the gap together; here it is the count this file mocks, no gap.
  liveChunkStatus: vi.fn(async (...a: unknown[]) => ({ chunks: await (await import("@/lib/coach/remote/liveAudio")).liveChunkCount(...(a as [string, string])), gap: false })),
  liveListenNoted: vi.fn(async () => true),
  noteLiveListen: vi.fn(async () => {}),
  liveCallTrimmed: vi.fn(async () => false),
  liveChunkCount: vi.fn(async () => 400),
  readLiveChunk: vi.fn(async (_c: string, _s: string, seq: number) => ({ bytes: Buffer.from([seq % 256]), contentType: "audio/webm;codecs=opus", start: seq === 0 })),
}));
import { GET } from "@/app/api/coach/remote/[id]/live-audio/route";
import { LiveListen } from "../LiveListen";

class FakeSB extends EventTarget {
  mode = "segments";
  n = 0;
  buffered = { get length() { return 1; }, start: () => 0, end: () => this.n * 15 } as unknown as TimeRanges;
  appendBuffer() { this.n += 1; setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
  remove() { setTimeout(() => this.dispatchEvent(new Event("updateend")), 0); }
}
class FakeMS extends EventTarget {
  static isTypeSupported = () => true;
  readyState = "open";
  constructor() { super(); setTimeout(() => this.dispatchEvent(new Event("sourceopen")), 0); }
  addSourceBuffer = () => new FakeSB();
  endOfStream() { this.readyState = "ended"; }
}

beforeEach(() => {
  vi.stubGlobal("MediaSource", FakeMS);
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    // Review round 64: the start goes on the call's record first.
    if (init?.method === "POST") return new Response(JSON.stringify({ noted: true }), { status: 201 });
    const req = new NextRequest(`http://t${u}`, { headers: { "x-real-ip": "10.0.0.9" } });
    return GET(req, { params: Promise.resolve({ id: "s1" }) });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("cx64 F1: listening to a long call", () => {
  it("a call 400 chunks in starts playing instead of stopping on the route's rate limit", async () => {
    const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>;
    render(<LiveListen sessionId="00000000-0000-4000-8000-000000000001" />);
    fireEvent.click(screen.getByRole("button", { name: "Listen" }));
    await waitFor(() => expect(play.mock.calls.length > 0 || !!screen.queryByRole("alert")).toBe(true), { timeout: 20_000 });
    expect(screen.queryByRole("alert")?.textContent ?? "").not.toMatch(/Too many requests/);
    expect(play).toHaveBeenCalled();
  }, 30_000);
});
