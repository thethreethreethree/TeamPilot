import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Library → Find a moment (founder's Coaching mode edits + picker "Just that moment", 2026-12-18): a teammate's call gives
 * a rep only the matched minute — its own cut copy, no grade, no link to the call; the rep's own call and a manager's
 * team open in full. Hidden and private calls never match; live calls and other modules' calls never match.
 */
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => st.after.push(fn) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => (st.signedOut ? null : { userId: st.viewer, companyId: "co1" })) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (st.manager ? { userId: st.viewer } : null))));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => ids) }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: vi.fn(async () => new Set(st.hidden)) }));
vi.mock("@/lib/coach/remote/trimRead", () => ({ activeTrimsBySession: vi.fn(async () => new Map(Object.entries(st.trims))) }));
vi.mock("@/lib/coach/remote/trimmedAudio", () => ({ playableAsset: vi.fn(async (a: { audioAssetUrl: string | null; active: unknown[] }) => (a.active.length && !st.wholeCopy ? null : a.audioAssetUrl)) }));
vi.mock("@/lib/coach/remote/trimmedAudioRender", () => ({ makeMissingClipCopies: vi.fn(async () => undefined), makeMissingCopies: vi.fn(async () => undefined) }));
vi.mock("@/lib/storage/assets", () => ({
  ASSETS_BUCKET: "assets",
  assetUrlToStoragePath: (u: string | null) => (u ? u.replace(/^assets\//, "") : null),
  getAssetObjectInfo: vi.fn(async (p: string) => (st.copies.includes(p) ? { sizeBytes: 1, contentType: "audio/mpeg" } : null)),
  signAssetUrls: vi.fn(async (paths: string[]) => new Map(paths.map((p) => [p, `https://signed/${p}`]))),
}));
const st = vi.hoisted(() => ({
  viewer: "me",
  manager: false,
  signedOut: false,
  hidden: [] as string[],
  copies: [] as string[],
  after: [] as Array<() => unknown>,
  repFilter: [] as unknown[],
  momentPitchReads: [] as unknown[],
  trims: {} as Record<string, unknown[]>,
  wholeCopy: false,
}));
const PEOPLE = [{ id: "me", full_name: "Me Rep" }, { id: "aaron", full_name: "Aaron Lee" }];
const ELEMENTS = [
  { pitch_id: "p-aaron", element_id: "close.simple", grade: "hit", points: 3, timestamp_s: 123, evidence: "Reserves the slot", created_at: "2026-12-10" },
  { pitch_id: "p-me", element_id: "close.options", grade: "partial", points: 1, timestamp_s: 30, evidence: "Offers morning or afternoon", created_at: "2026-12-11" },
  { pitch_id: "p-live", element_id: "close.simple", grade: "hit", points: 3, timestamp_s: 10, evidence: null, created_at: "2026-12-12" },
  { pitch_id: "p-door", element_id: "close.simple", grade: "hit", points: 3, timestamp_s: 10, evidence: null, created_at: "2026-12-12" },
];
const BONUS_EVENTS = [
  { pitch_id: "p-aaron", type: "bonus", item_id: "bonus.hardFollowUp", points: 2, timestamp_s: 400, evidence: "Books Tuesday at 3", created_at: "2026-12-10" },
];
const PITCHES = [
  { id: "p-aaron", session_id: "s-aaron", rep_id: "aaron" },
  { id: "p-me", session_id: "s-me", rep_id: "me" },
  { id: "p-live", session_id: "s-live", rep_id: "aaron" },
  { id: "p-door", session_id: "s-door", rep_id: "aaron" },
];
const SESSIONS = [
  { id: "s-aaron", agent_id: "aaron", context: "phone", status: "ended", client_label: "Pat", started_at: "2026-12-10T10:00:00Z", audio_asset_url: "assets/a.mp3" },
  { id: "s-me", agent_id: "me", context: "video", status: "ended", client_label: "Sam", started_at: "2026-12-11T10:00:00Z", audio_asset_url: "assets/m.mp3" },
  { id: "s-live", agent_id: "aaron", context: "phone", status: "active", client_label: "Live", started_at: "2026-12-12T10:00:00Z", audio_asset_url: null },
  { id: "s-door", agent_id: "aaron", context: "in_person", status: "ended", client_label: "Door", started_at: "2026-12-12T10:00:00Z", audio_asset_url: "assets/d.mp3" },
];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const filters: Array<[string, string, unknown]> = [];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "order", "limit", "not", "range"]) b[m] = () => b;
      b.eq = (k: string, v: unknown) => (filters.push(["eq", k, v]), b);
      b.in = (k: string, v: unknown) => (filters.push(["in", k, v]), b);
      // pitch_scores is read with its call embedded (coaching_sessions!inner), filtered on the call's context.
      const val = (row: Record<string, unknown>, k: string) =>
        k === "coaching_sessions.context" ? SESSIONS.find((x) => x.id === row.session_id)?.context : row[k];
      const pass = (row: Record<string, unknown>) =>
        filters.every(([op, k, v]) => (k === "company_id" || k === "status" ? true : op === "eq" ? val(row, k) === v : (v as unknown[]).includes(val(row, k))));
      b.then = (res: (v: unknown) => unknown) => {
        if (t === "pitch_scores") st.repFilter.push(...filters.filter(([, k]) => k === "rep_id").map(([, , v]) => v));
        if (t === "pitch_score_elements" || t === "pitch_score_events") st.momentPitchReads.push(...filters.filter(([, k]) => k === "pitch_id").flatMap(([, , v]) => v as unknown[]));
        const rows = t === "profiles" ? PEOPLE : t === "pitch_score_elements" ? ELEMENTS : t === "pitch_score_events" ? BONUS_EVENTS : t === "pitch_scores" ? PITCHES : t === "coaching_sessions" ? SESSIONS : [];
        return res({ data: rows.filter(pass), error: null });
      };
      return b;
    },
  }),
}));
import { GET, POST } from "../route";

const ask = async (body: Record<string, unknown>) => {
  const r = await POST(new Request("http://t/x", { method: "POST", body: JSON.stringify(body) }) as never);
  return { status: r.status, json: (await r.json()) as { topic: string | null; moments: Array<Record<string, unknown>>; error?: string } };
};
beforeEach(() => {
  st.viewer = "me";
  st.manager = false;
  st.signedOut = false;
  st.hidden = [];
  st.copies = [];
  st.after = [];
  st.repFilter = [];
  st.momentPitchReads = [];
  st.trims = {};
  st.wholeCopy = false;
});

describe("Find a moment", () => {
  it("the founder's example: closing, everyone — only finished phone and video calls, best first", async () => {
    const { status, json } = await ask({ question: "How does aaron close an account", rep: "everyone" });
    expect(status).toBe(200);
    expect(json.topic).toBe("Close");
    expect(json.moments.map((m) => m.sessionId)).toEqual(["s-aaron", "s-me"]);
    expect(json.moments[0]).toMatchObject({ repName: "Aaron Lee", skill: "Simple close", startMs: 120_000, endMs: 180_000 });
  });
  it("a teammate's call: just that moment — the cut copy, no grade, no link; the first search has it cut", async () => {
    const { json } = await ask({ question: "closing" });
    const peer = json.moments.find((m) => m.sessionId === "s-aaron")!;
    expect(peer).toMatchObject({ canOpenCall: false, clipOnly: true, grade: null, preparing: true, audioUrl: null });
    expect(st.after).toHaveLength(1);
    st.copies = ["co1/s-aaron/trimmed/clip-120000-180000.mp3"];
    const again = (await ask({ question: "closing" })).json.moments.find((m) => m.sessionId === "s-aaron")!;
    expect(String(again.audioUrl)).toContain("clip-120000-180000.mp3");
    expect(again.audioUrl).not.toContain("a.mp3");
  });
  it("the rep's own call opens in full, at the moment, with its grade", async () => {
    const { json } = await ask({ question: "closing" });
    expect(json.moments.find((m) => m.sessionId === "s-me")).toMatchObject({ canOpenCall: true, clipOnly: false, grade: "partial", audioUrl: "https://signed/m.mp3" });
  });
  it("the rep's own call with a cut elsewhere and no cut copy yet: says it is being cut and queues the copy (review 2026-12-20)", async () => {
    st.trims = { "s-me": [{ id: "t1", start_ms: 0, end_ms: 5_000, created_at: "2026-12-11T11:00:00Z", trimmed_by: "m" }] };
    const { json } = await ask({ question: "closing" });
    expect(json.moments.find((m) => m.sessionId === "s-me")).toMatchObject({ canOpenCall: true, trimmed: false, preparing: true, audioUrl: null });
    expect(st.after.length).toBeGreaterThanOrEqual(1);
    const { makeMissingCopies } = await import("@/lib/coach/remote/trimmedAudioRender");
    for (const f of st.after) await f();
    expect(makeMissingCopies).toHaveBeenCalledWith([expect.objectContaining({ sessionId: "s-me", sourcePath: "m.mp3" })]);
  });
  it("a manager hears their team's calls in full", async () => {
    st.manager = true;
    const { json } = await ask({ question: "closing" });
    expect(json.moments.find((m) => m.sessionId === "s-aaron")).toMatchObject({ canOpenCall: true, clipOnly: false, grade: "hit", audioUrl: "https://signed/a.mp3" });
  });
  it("a bonus moment: a follow-up set is found in the bonus record, as a hit", async () => {
    st.manager = true;
    const { json } = await ask({ question: "setting the next meeting" });
    expect(json.topic).toBe("Hard follow-up set");
    expect(json.moments).toHaveLength(1);
    expect(json.moments[0]).toMatchObject({ sessionId: "s-aaron", skill: "Hard follow-up set", grade: "hit", startMs: 397_000 });
  });
  it("a hidden or private call never matches", async () => {
    st.hidden = ["s-aaron"];
    const { json } = await ask({ question: "closing" });
    expect(json.moments.map((m) => m.sessionId)).toEqual(["s-me"]);
  });
  it("one person: only their calls are read", async () => {
    const { json } = await ask({ question: "closing", rep: "aaron" });
    expect(st.repFilter).toEqual(["aaron"]);
    expect(json.moments.map((m) => m.sessionId)).toEqual(["s-aaron"]);
  });
  it("reads moments only on the chosen calls: door pitches and other reps can't fill the window", async () => {
    await ask({ question: "closing" });
    expect(new Set(st.momentPitchReads)).toEqual(new Set(["p-aaron", "p-me", "p-live"]));
    st.momentPitchReads = [];
    await ask({ question: "closing", rep: "me" });
    expect(st.momentPitchReads).toEqual(["p-me"]);
  });
  it("no scorecard skill in the question: no moments and no topic, said by the page", async () => {
    expect((await ask({ question: "the weather" })).json).toEqual({ topic: null, moments: [] });
  });
  it("refuses an empty question, someone outside the company, and a signed-out caller", async () => {
    expect((await ask({ question: " " })).status).toBe(400);
    expect((await ask({ question: "closing", rep: "stranger" })).status).toBe(400);
    st.signedOut = true;
    expect((await ask({ question: "closing" })).status).toBe(401);
  });
  it("GET lists the company's people for the Who question, marking me", async () => {
    const r = await GET(new Request("http://t/x") as never);
    expect(await r.json()).toEqual({ people: [{ id: "me", name: "Me Rep", me: true }, { id: "aaron", name: "Aaron Lee", me: false }] });
  });
});
