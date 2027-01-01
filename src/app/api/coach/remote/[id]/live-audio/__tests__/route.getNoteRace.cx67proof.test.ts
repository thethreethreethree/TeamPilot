import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * cx67 proof F5: round 66 made GET write the listener's live_listens row when it finds none (a page from before the start
 * request). It reads, then writes, with nothing between: two GETs from the same listener that arrive together (two tabs
 * on the call, or the count and a chunk read racing on a reload) both find no row and both write one, so the rep's page
 * says this person "started listening" twice at the same moment, though they started once. Modelled here with a table
 * whose read sees only rows already written. Fixed by 0613: GET writes through rss_note_live_listen_if_none, one locked
 * database step, modelled here as a check and write with no round trip between them (the probe proves the lock).
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "mgr1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ tag: "caller" }) }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(async () => ({ id: "s1", companyId: "coS", context: "phone", status: "active", agentId: "rep1" })),
}));
const table = vi.hoisted(() => ({ rows: [] as string[] }));
const tick = () => new Promise((r) => setTimeout(r, 0));
vi.mock("@/lib/coach/remote/liveAudio", () => ({
  liveChunkStatus: vi.fn(async () => ({ chunks: 0, gap: false })),
  liveCallTrimmed: vi.fn(async () => false),
  readLiveChunk: vi.fn(async () => null),
  liveListenNoted: vi.fn(async (_c: string, _s: string, who: string) => {
    const seen = table.rows.includes(who);
    await tick(); // a database round trip
    return seen;
  }),
  noteLiveListen: vi.fn(async (_c: string, _s: string, _r: string | null, who: string) => {
    await tick();
    table.rows.push(who);
  }),
  noteLiveListenIfNone: vi.fn(async (_c: string, _s: string, _r: string | null, who: string) => {
    await tick();
    if (!table.rows.includes(who)) table.rows.push(who);
  }),
}));

import { GET } from "../route";

const req = () => {
  const r = new Request("http://t/api/coach/remote/s1/live-audio") as unknown as Request & { nextUrl: URL };
  r.nextUrl = new URL(r.url);
  return r as never;
};
const P = () => ({ params: Promise.resolve({ id: "s1" }) });

beforeEach(() => {
  table.rows = [];
});

describe("cx67 F5: GET's own listen note under two requests at once", () => {
  it("one listener's two simultaneous reads put one start on the call's record", async () => {
    const [a, b] = await Promise.all([GET(req(), P()), GET(req(), P())]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(table.rows).toEqual(["mgr1"]);
  });
  it("control: one after the other writes one", async () => {
    await GET(req(), P());
    await GET(req(), P());
    expect(table.rows).toEqual(["mgr1"]);
  });
});
