import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/remote/:id/stats (RSS Phase 2). Pins: a session RLS hides is a 404; door/meetings are not remote;
 * the numbers come from loadSessionTiming (the pipeline's own read) and say when they were estimated; the rep's
 * averages leave this session out and use each session's latest transcript version; no benchmark appears.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/coach/remote/interactionStats", () => ({ loadSessionTiming: vi.fn() }));
const info = vi.hoisted(() => ({ type: null as string | null, reads: [] as string[] }));
vi.mock("@/lib/storage/assets", () => ({
  assetUrlToStoragePath: (u: string | null) => (u?.startsWith("assets/") ? u.slice(7) : null),
  signAssetUrl: vi.fn(async () => "https://signed.example/a.mp3"),
  getAssetObjectInfo: vi.fn(async (p: string) => (info.reads.push(p), { sizeBytes: 10, contentType: info.type })),
}));
const past = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, trims: [] as Array<{ id: string; start_ms: number; end_ms: number }>, trimsFail: false, copy: false, ops: [] as unknown[][] }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/coach/remote/trimRead", () => ({
  activeTrimsBySession: vi.fn(async (_a: unknown, _c: string, ids: string[]) => {
    if (past.trimsFail) throw new Error("boom");
    return new Map(ids.map((i) => [i, past.trims]));
  }),
}));
vi.mock("@/lib/coach/remote/trimmedAudio", () => ({
  playablePath: vi.fn(async (a: { sourcePath: string; active: unknown[] }) => (!a.active.length ? { path: a.sourcePath } : past.copy ? { path: "co1/s1/trimmed/x.mp3" } : { preparing: true })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => {
      const b: Record<string, unknown> = {};
      let lim = Infinity;
      for (const m of ["select", "eq", "neq", "gte", "order"]) b[m] = (...a: unknown[]) => (past.ops.push([m, ...a]), b);
      b.limit = (n: number) => ((lim = n), b);
      b.range = async (a: number, z: number) => ({ data: past.rows.slice(a, z + 1), error: null });
      b.then = (res: (v: unknown) => unknown) => res({ data: past.rows.slice(0, lim), error: null });
      return b;
    },
  }),
}));

import { getSession } from "@/lib/data/salesCoach";
import { loadSessionTiming } from "@/lib/coach/remote/interactionStats";
import { GET } from "../route";

const mock = <T,>(f: T) => f as unknown as ReturnType<typeof vi.fn>;
const call = () => GET(new Request("http://t/x") as never, { params: Promise.resolve({ id: "s1" }) });

beforeEach(() => {
  info.type = null;
  info.reads = [];
  past.ops = [];
  past.rows = [];
  past.trims = [];
  past.trimsFail = false;
  past.copy = false;
  mock(getSession).mockResolvedValue({ id: "s1", audioAssetUrl: "assets/co1/a.mp3" });
});

describe("GET /api/coach/remote/:id/stats", () => {
  it("404 when RLS hides the session", async () => {
    mock(getSession).mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });

  it("the averages cover calls that happened in the last 30 days, and say whose they are (review 2026-12-21)", async () => {
    const t = { sessionId: "s1", companyId: "co1", repId: "rep1", transcriptVersion: 1, estimated: false, untimed: 0, segments: [{ speaker: "rep", startMs: 0, endMs: 3000, text: "Hi" }] };
    mock(loadSessionTiming).mockResolvedValue(t);
    expect((await (await call()).json()).ownCall).toBe(true);
    const gte = past.ops.filter((o) => o[0] === "gte").map((o) => o[1]);
    expect(gte).toEqual(["coaching_sessions.started_at"]);
    expect(String(past.ops.find((o) => o[0] === "select" && String(o[1]).includes("talk_ratio_time"))?.[1])).toContain("coaching_sessions!inner(started_at)");
    mock(loadSessionTiming).mockResolvedValue({ ...t, repId: "rep2" });
    expect((await (await call()).json()).ownCall).toBe(false);
  });
  it("not remote → { remote: false }", async () => {
    mock(loadSessionTiming).mockResolvedValue(null);
    expect(await (await call()).json()).toEqual({ remote: false });
  });

  it("a busy rep's month is averaged over every call, not 500 rows (review 2026-12-20)", async () => {
    mock(loadSessionTiming).mockResolvedValue({ sessionId: "s1", companyId: "co1", repId: "rep1", transcriptVersion: 1, estimated: false, untimed: 0, segments: [{ speaker: "rep", startMs: 0, endMs: 3000, text: "Hi there" }] });
    past.rows = Array.from({ length: 1200 }, (_, i) => ({ session_id: `p${String(i).padStart(4, "0")}`, transcript_version: 1, talk_ratio_time: 0.5, longest_rep_monologue_ms: 1000, longest_customer_story_ms: 1000, interactivity: 4, patience_ms: 600, rep_questions_per_hour: 20 }));
    const j = await (await call()).json();
    expect(j.averages).toMatchObject({ sessions: 1200 });
  });
  it("numbers, lanes, the estimated flag, a signed audio URL and the rep's own averages (latest version, this session excluded)", async () => {
    mock(loadSessionTiming).mockResolvedValue({
      sessionId: "s1", companyId: "co1", repId: "rep1", transcriptVersion: 1, estimated: true, untimed: 0,
      segments: [
        { speaker: "rep", startMs: 0, endMs: 3000, text: "How are you?" },
        { speaker: "customer", startMs: 3500, endMs: 6000, text: "Good" },
      ],
    });
    past.rows = [
      { session_id: "s9", transcript_version: 2, talk_ratio_time: 0.5, longest_rep_monologue_ms: 1000, longest_customer_story_ms: 1000, interactivity: 4, patience_ms: 600, rep_questions_per_hour: 20 },
      { session_id: "s9", transcript_version: 1, talk_ratio_time: 0.9, longest_rep_monologue_ms: 9000, longest_customer_story_ms: 0, interactivity: 1, patience_ms: 100, rep_questions_per_hour: 1 },
    ];
    const body = await (await call()).json();
    expect(body).toMatchObject({ remote: true, measurable: true, estimated: true, audioUrl: "https://signed.example/a.mp3" });
    expect(body.lanes.rep).toEqual([[0, 3000]]);
    expect(body.stats.talkRatioTime).toBeCloseTo(3000 / 5500, 5);
    expect(body.averages).toMatchObject({ talkRatioTime: 0.5, sessions: 1 });
    expect(JSON.stringify(body)).not.toMatch(/benchmark/i);
    expect(body.questions).toEqual([{ atMs: 0, text: "How are you?" }]); // F9.6 points of interest
    expect(body.customerQuestions).toEqual([]); // C-CI-26: "Good" is not a question
    expect(body.lead).toBeNull(); // C-CI-110: two lines are too few to say who led
  });

  it("review 2026-12-13: a call with trims gets only its silenced copy, nothing while it's being made, nothing if trims can't be read", async () => {
    const { signAssetUrl } = await import("@/lib/storage/assets");
    mock(loadSessionTiming).mockResolvedValue({ sessionId: "s1", companyId: "co1", repId: "rep1", transcriptVersion: 1, estimated: false, untimed: 0, segments: [{ speaker: "rep", startMs: 0, endMs: 3000, text: "Hi" }] });
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "assets/co1/a.mp3" });
    past.trims = [{ id: "t1", start_ms: 1000, end_ms: 2000 }];
    expect(await (await call()).json()).toMatchObject({ audioUrl: null, audioPreparing: true, audioUnchecked: false });
    past.copy = true;
    mock(signAssetUrl).mockClear();
    expect(await (await call()).json()).toMatchObject({ audioUrl: "https://signed.example/a.mp3", audioPreparing: false });
    expect(mock(signAssetUrl).mock.calls[0]![0]).toMatchObject({ storagePath: "co1/s1/trimmed/x.mp3" });
    past.trimsFail = true;
    expect(await (await call()).json()).toMatchObject({ audioUrl: null, audioUnchecked: true });
  });
  it("an outside link is handed out only while the call has no cuts (review 2026-12-21)", async () => {
    mock(loadSessionTiming).mockResolvedValue({ sessionId: "s1", companyId: "co1", repId: "rep1", transcriptVersion: 1, estimated: false, untimed: 0, segments: [{ speaker: "rep", startMs: 0, endMs: 3000, text: "Hi" }] });
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "https://outside.example/call.mp3" });
    expect(await (await call()).json()).toMatchObject({ audioUrl: "https://outside.example/call.mp3", audioWithheld: false });
    past.trims = [{ id: "t1", start_ms: 1000, end_ms: 2000 }];
    expect(await (await call()).json()).toMatchObject({ audioUrl: null, audioWithheld: true });
    past.trimsFail = true;
    expect(await (await call()).json()).toMatchObject({ audioUrl: null, audioUnchecked: true });
  });

  // C-CI-04: an uploaded video is said to be video, so the page plays it with a picture.
  const timed = () => mock(loadSessionTiming).mockResolvedValue({ sessionId: "s1", companyId: "co1", repId: "rep1", transcriptVersion: 1, estimated: false, untimed: 0, segments: [{ speaker: "rep", startMs: 0, endMs: 3000, text: "Hi" }] });
  it("a recording stored as video is audioIsVideo; one stored as audio under the same kind of name is not", async () => {
    timed();
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "assets/co1/2026/12/f.mp4" });
    info.type = "video/mp4";
    expect(await (await call()).json()).toMatchObject({ audioIsVideo: true });
    expect(info.reads).toEqual(["co1/2026/12/f.mp4"]);
    info.type = "audio/mp4";
    expect(await (await call()).json()).toMatchObject({ audioIsVideo: false });
  });
  it("an .mp3 is audio without reading its type; a silenced copy is audio; an outside .mov link is video", async () => {
    timed();
    expect(await (await call()).json()).toMatchObject({ audioIsVideo: false });
    expect(info.reads).toEqual([]);
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "assets/co1/2026/12/f.mp4" });
    info.type = "video/mp4";
    past.trims = [{ id: "t1", start_ms: 1000, end_ms: 2000 }];
    past.copy = true;
    expect(await (await call()).json()).toMatchObject({ audioIsVideo: false, audioUrl: "https://signed.example/a.mp3" });
    past.trims = [];
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "https://outside.example/call.mov" });
    expect(await (await call()).json()).toMatchObject({ audioIsVideo: true });
  });
  it("a type read that throws still plays the recording, judged by its name (cross-exam round 43, survivor 103)", async () => {
    timed();
    const { getAssetObjectInfo } = await import("@/lib/storage/assets");
    mock(getAssetObjectInfo).mockRejectedValueOnce(new Error("storage down"));
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "assets/co1/2026/12/f.mov" });
    expect(await (await call()).json()).toMatchObject({ audioUrl: "https://signed.example/a.mp3", audioUnchecked: false, audioIsVideo: true });
    mock(getAssetObjectInfo).mockRejectedValueOnce(new Error("storage down"));
    mock(getSession).mockResolvedValue({ id: "s1", companyId: "co1", audioAssetUrl: "assets/co1/2026/12/f.mp4" });
    expect(await (await call()).json()).toMatchObject({ audioUrl: "https://signed.example/a.mp3", audioUnchecked: false, audioIsVideo: false });
  });
});
