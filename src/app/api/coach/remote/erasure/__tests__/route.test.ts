import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
// Cross-exam round 66 (0610): the call is marked as having its audio removed before anything is removed. The mark is
// tested on its own (audioRemovedMark.round66 and the order tests); here it succeeds and is counted.
const marked = vi.hoisted(() => ({ ids: [] as string[], fail: false }));
vi.mock("@/lib/coach/v5/audioRemovedMark", () => ({
  markAudioRemoved: vi.fn(async (_db: unknown, _co: string, id: string) => {
    marked.ids.push(id);
    return marked.fail ? { ok: false, message: "down" } : { ok: true };
  }),
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn() }));
vi.mock("@/lib/audit/recordAudit", () => ({ recordAudit: vi.fn(async () => true) }));
vi.mock("@/lib/coach/v5/removeRecordingAudio", () => ({ removeRecordingAudio: vi.fn(), removeSessionChunks: vi.fn() }));
const topics = vi.hoisted(() => ({ result: { groups: [], members: [] } as { groups: string[]; members: string[] } | null }));
vi.mock("@/lib/coach/remote/marketErasure", () => ({ topicMembersOnlyIn: vi.fn(async () => topics.result) }));
const db = vi.hoisted(() => ({
  live: [] as string[],
  liveError: null as unknown,
  liveQueries: [] as Array<{ company: unknown; ids: string[]; or: string }>,
  justEnded: [] as string[],
  log: [] as string[],
  matches: [] as unknown[],
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
  audio: [] as unknown[],
  eraseError: null as unknown,
  requests: [] as unknown[],
  completions: [] as unknown[],
  completionsError: null as unknown,
  plans: [] as unknown[],
  planArgs: null as Record<string, unknown> | null,
  prospects: [] as unknown[],
  prospectArgs: null as Record<string, unknown> | null,
  people: [] as Array<{ entity: string; id: string; name: string | null; detail: string | null }>,
  peopleArgs: null as Record<string, unknown> | null,
  briefs: [] as Array<{ entity: string; brief_id: number; subject_id: string; subject_name: string | null }>,
  briefArgs: null as Record<string, unknown> | null,
  briefError: null as unknown,
  briefsMissing: false,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {},
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.log.push(`rpc:${fn}`);
      if (fn === "rss_erasure_matches") return { data: db.matches, error: null, args };
      if (fn === "rss_erasure_day_plan_matches") return { data: db.plans, error: null };
      if (fn === "rss_erasure_prospect_matches") return { data: db.prospects, error: null };
      if (fn === "rss_erasure_contact_matches") return { data: db.people, error: null };
      if (fn === "rss_erasure_brief_matches") return db.briefsMissing ? { data: null, error: { code: "PGRST202", message: "no fn" } } : { data: db.briefs, error: null };
      if (fn === "rss_erase_brief_mentions") {
        db.briefArgs = args;
        return db.briefError ? { data: null, error: db.briefError } : { data: db.briefs.length, error: null };
      }
      if (fn === "rss_erase_contacts") {
        db.peopleArgs = args;
        return { data: (args.p_contacts as unknown[]).length + (args.p_accounts as unknown[]).length, error: null };
      }
      if (fn === "rss_erase_prospects") {
        db.prospectArgs = args;
        return { data: (args.p_prospects as unknown[]).length, error: null };
      }
      if (fn === "rss_erase_topic_members") return { data: (args.p_groups as unknown[]).length, error: null };
      if (fn === "rss_erase_day_plans") {
        db.planArgs = args;
        return { data: (args.p_plans as unknown[]).length, error: null };
      }
      return { data: db.eraseError ? null : { sessions: (args.p_sessions as unknown[]).length }, error: db.eraseError };
    },
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      let liveCheck = false;
      let company: unknown = undefined;
      let inIds: string[] | null = null;
      let orText = "";
      for (const m of ["select", "not", "order", "limit"]) b[m] = () => b;
      b.in = (_c: string, v: string[]) => ((inIds = v), b);
      b.or = (f: string) => ((orText = f), (liveCheck ||= f.startsWith("status.eq.active,ended_at.gt.")), b);
      b.eq = (c: string, v: unknown) => {
        if (c === "company_id") company = v;
        return b;
      };
      b.then = (res: (v: unknown) => unknown) => {
        // The still-going-on check (supervisor round 67): the asked calls that are active, within the ids asked about.
        if (table === "coaching_sessions" && liveCheck) {
          db.liveQueries.push({ company, ids: inIds ?? [], or: orText });
          if (db.liveError) return res({ data: null, error: db.liveError });
          const within = (id: string) => inIds === null || inIds.includes(id);
          return res({ data: [...db.live.filter(within).map((id) => ({ id, status: "active" })), ...db.justEnded.filter(within).map((id) => ({ id, status: "ended" }))], error: null });
        }
        if (table === "erasure_requests") return res({ data: db.requests, error: null });
        if (table === "erasure_completions") return res({ data: db.completionsError ? null : db.completions, error: db.completionsError });
        if (table === "profiles") return res({ data: [{ id: "ceo", full_name: "Casey CEO" }], error: null });
        return res({ data: table === "coaching_sessions" ? db.audio : [], error: null });
      };
      b.insert = (row: Record<string, unknown>) => {
        db.log.push(`insert:${table}`);
        db.inserts.push({ table, row });
        return { select: () => ({ maybeSingle: async () => ({ data: { id: "req-1" }, error: null }) }) };
      };
      return b;
    },
  }),
}));

import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { removeRecordingAudio, removeSessionChunks } from "@/lib/coach/v5/removeRecordingAudio";
import { GET, POST } from "../route";
import { unfinishedRequests } from "@/lib/coach/remote/erasure";

const ADMIN = { userId: "ceo", companyId: "co1", role: "CEO", isAdmin: true };
const post = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) }) as never;
const M = (id: string) => ({ session_id: id, started_at: "2026-11-19T10:00:00Z", agent_id: "rep1", client_label: "Pat", context: "phone", snippet: "reach me at 555" });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
  db.live = [];
  db.liveError = null;
  db.liveQueries = [];
  db.justEnded = [];
  db.log = [];
  db.inserts = [];
  db.matches = [M("s1"), M("s2")];
  db.people = [];
  db.peopleArgs = null;
  db.briefs = [];
  db.briefArgs = null;
  db.briefError = null;
  db.briefsMissing = false;
  db.audio = [];
  db.eraseError = null;
  db.requests = [];
  db.completions = [];
  db.completionsError = null;
  db.plans = [];
  db.planArgs = null;
  db.prospects = [];
  db.prospectArgs = null;
  vi.mocked(resolveApiAuth).mockResolvedValue(ADMIN as never);
  vi.mocked(removeRecordingAudio).mockResolvedValue({ ok: true, chunksRemoved: 0 });
  vi.mocked(removeSessionChunks).mockResolvedValue({ ok: true, removed: 0 });
});

describe("POST /api/coach/remote/erasure", () => {
  // Cross-exam round 66 (0610): every asked call is marked before any audio is removed.
  it("marks every asked call's audio removed before any recording or chunk is removed", async () => {
    marked.ids = [];
    marked.fail = false;
    db.audio = [{ id: "s1", company_id: "co1", audio_asset_url: "assets-v1/co1/s1/recording.webm" }];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1", "s2"] }));
    expect(res.status).toBe(200);
    expect(marked.ids).toEqual(["s1", "s2"]);
    const { markAudioRemoved } = await import("@/lib/coach/v5/audioRemovedMark");
    const lastMark = Math.max(...vi.mocked(markAudioRemoved).mock.invocationCallOrder.slice(-2));
    expect(lastMark).toBeLessThan(Math.min(...vi.mocked(removeRecordingAudio).mock.invocationCallOrder, ...vi.mocked(removeSessionChunks).mock.invocationCallOrder));
  });
  it("a call still going on: 409, nothing marked, recorded or erased (supervisor round 67)", async () => {
    marked.ids = [];
    db.live = ["s2"];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1", "s2"] }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ liveCalls: 1, liveCallIds: ["s2"], justEndedIds: [], error: "One of these calls is still going on, marked below. Nothing was erased: untick it, or erase once it has ended. A call left open is normally closed by itself up to about 7 hours after it started." });
    expect(marked.ids).toEqual([]);
    expect(db.inserts.filter((i) => i.table === "erasure_requests")).toEqual([]);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(removeSessionChunks).not.toHaveBeenCalled();
  });
  it("a call that ended under 6 minutes ago is refused too, named, nothing erased: its summary may still be written (supervisor round 68)", async () => {
    marked.ids = [];
    db.justEnded = ["s1"];
    const before = Date.now();
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1", "s2"] }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ liveCalls: 0, liveCallIds: [], justEndedIds: ["s1"], error: "One of these calls ended less than 6 minutes ago, marked below, and its summary may still be being written. Nothing was erased: erase again in a few minutes." });
    const at = Date.parse(db.liveQueries[0]!.or.replace("status.eq.active,ended_at.gt.", ""));
    expect(before - at).toBeGreaterThanOrEqual(6 * 60 * 1000 - 50);
    expect(before - at).toBeLessThan(6 * 60 * 1000 + 1000);
    expect(marked.ids).toEqual([]);
    expect(db.inserts.filter((i) => i.table === "erasure_requests")).toEqual([]);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
  });
  it("a call still going on past the first 150 asked is found too, and every check is this company's (cross-exam round 68)", async () => {
    marked.ids = [];
    const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
    db.matches = ids.map(M);
    db.live = ["s180"];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ids }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ liveCalls: 1 });
    expect(db.liveQueries.map((q) => q.ids.length)).toEqual([150, 50]);
    expect(db.liveQueries.every((q) => q.company === "co1")).toBe(true);
    expect(marked.ids).toEqual([]);
  });
  it("the still-going-on check failing stops the erasure before anything happens", async () => {
    marked.ids = [];
    db.liveError = { message: "boom" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"] }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/Nothing was erased/);
    expect(marked.ids).toEqual([]);
    expect(db.inserts.filter((i) => i.table === "erasure_requests")).toEqual([]);
  });
  it("a mark that can't be written stops the erasure before anything is removed or erased", async () => {
    marked.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.audio = [{ id: "s1", company_id: "co1", audio_asset_url: "assets-v1/co1/s1/recording.webm" }];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"] }));
    marked.fail = false;
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toMatch(/Nothing was erased/);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
    expect(removeSessionChunks).not.toHaveBeenCalled();
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
  });
  beforeEach(() => {
    topics.result = { groups: [], members: [] };
  });
  it("topic-group members only on the erased calls are blanked before the calls are erased (0385)", async () => {
    topics.result = { groups: ["g1"], members: ["betty's divorce"] };
    db.audio = [];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"] }));
    expect(res.status).toBe(200);
    expect(db.log.slice(-2)).toEqual(["rpc:rss_erase_topic_members", "rpc:rss_erase_sessions"]);
    expect(await res.json()).toMatchObject({ topicMembersErased: 1 });
  });
  it("topic groups that can't be checked stop the erasure before the calls' step (safe to repeat)", async () => {
    topics.result = null;
    db.audio = [];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"] }));
    expect(res.status).toBe(500);
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
  });
  it("a manager who is not a company admin is refused before any search", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue({ ...ADMIN, isAdmin: false } as never);
    expect((await POST(post({ action: "find", kind: "phone", value: "5550100123" }))).status).toBe(403);
    expect(db.log).toEqual([]);
  });
  it("find: returns the matches with the line, and the hint, never the identifier", async () => {
    const body = await (await POST(post({ action: "find", kind: "phone", value: "+1 555 010 0123" }))).json();
    expect(body.hint).toBe("phone ••••0123");
    expect(body.matches.map((m: { sessionId: string }) => m.sessionId)).toEqual(["s1", "s2"]);
    expect(db.inserts).toEqual([]);
  });
  it("erase refuses a call the search did not return, and writes nothing", async () => {
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1", "not-a-match"] }));
    expect(res.status).toBe(400);
    expect(db.inserts).toEqual([]);
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
  });
  it("a recording that can't be removed stops everything before the database is touched", async () => {
    db.audio = [{ id: "s1", company_id: "co1", audio_asset_url: "weird://x" }];
    vi.mocked(removeRecordingAudio).mockResolvedValue({ ok: false, reason: "malformed-pointer" });
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"] }));
    expect(res.status).toBe(409);
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("erase, in order: search again, record the request (hash + hint only), remove audio, erase, audit", async () => {
    db.audio = [{ id: "s1", company_id: "co1", audio_asset_url: "assets-v1/co1/s1/recording.webm" }];
    const res = await POST(post({ action: "erase", kind: "phone", value: "+1 (555) 010-0123", sessionIds: ["s1"] }));
    expect(res.status).toBe(200);
    expect(db.log).toEqual(["rpc:rss_erasure_matches", "rpc:rss_erasure_day_plan_matches", "rpc:rss_erasure_prospect_matches", "rpc:rss_erasure_contact_matches", "rpc:rss_erasure_brief_matches", "insert:erasure_requests", "rpc:rss_erase_brief_mentions", "rpc:rss_erase_sessions"]);
    const reqRow = db.inserts[0]!.row;
    expect(reqRow).toMatchObject({ company_id: "co1", requested_by: "ceo", match_kind: "phone", match_hint: "phone ••••0123" });
    expect(String(reqRow.match_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(reqRow)).not.toContain("5550100123"); // the identifier itself is never stored
    expect(removeRecordingAudio).toHaveBeenCalledOnce();
    expect(recordAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "erasure.request", objectId: "req-1" }));
    expect(await res.json()).toMatchObject({ erased: 1, audioRemoved: 1 });
  });
  // 2026-11-23: §3.1.1 item 2 — recordings deleted, including live chunks of a call that never got a recording pointer.
  it("clears every asked call's own audio folder, including a call with no recording file", async () => {
    db.audio = [{ id: "s1", company_id: "co1", audio_asset_url: "assets-v1/co1/s1/recording.webm" }];
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1", "s2"] }));
    expect(res.status).toBe(200);
    expect(removeRecordingAudio).toHaveBeenCalledOnce(); // only s1 has a pointer
    expect(vi.mocked(removeSessionChunks).mock.calls.map((c) => c[1])).toEqual([
      { companyId: "co1", sessionId: "s1" },
      { companyId: "co1", sessionId: "s2" },
    ]);
  });
  it("a chunk folder that can't be cleared stops the erasure before the database is touched", async () => {
    vi.mocked(removeSessionChunks).mockResolvedValue({ ok: false, reason: "storage-failed", message: "listing chunks: boom" });
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s2"] }));
    expect(res.status).toBe(500);
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
    expect((await res.json()).error).toMatch(/nothing else was erased/i);
  });
  it("no hashing key on the server: refused before anything is recorded or removed", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const res = await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"] }));
    expect(res.status).toBe(503);
    expect(db.inserts).toEqual([]);
    expect(removeRecordingAudio).not.toHaveBeenCalled();
  });
});

// OPEN.md 2026-11-20 review: a failed erasure leaves a request with no completion; Settings → Protection lists those.
const R = (id: string, hash: string, at: string) => ({ id, match_hash: hash, match_kind: "phone", match_hint: "phone x0123", requested_by: "ceo", created_at: at });
const NOW = Date.parse("2026-11-21T12:00:00Z");

describe("unfinishedRequests", () => {
  it("a request with no completion, older than the grace, is unfinished", () => {
    expect(unfinishedRequests([R("r1", "h", "2026-11-21T10:00:00Z")], new Set(), NOW).map((u) => u.id)).toEqual(["r1"]);
  });
  it("a completed request is not", () => {
    expect(unfinishedRequests([R("r1", "h", "2026-11-21T10:00:00Z")], new Set(["r1"]), NOW)).toEqual([]);
  });
  it("a LATER completed request for the same customer finishes it (the retry worked)", () => {
    const rows = [R("r1", "h", "2026-11-21T10:00:00Z"), R("r2", "h", "2026-11-21T10:05:00Z")];
    expect(unfinishedRequests(rows, new Set(["r2"]), NOW)).toEqual([]);
  });
  it("an EARLIER completion does not excuse a later failure, nor does another customer's", () => {
    const rows = [R("r1", "h", "2026-11-21T09:00:00Z"), R("r2", "h", "2026-11-21T10:00:00Z"), R("r3", "other", "2026-11-21T11:00:00Z")];
    expect(unfinishedRequests(rows, new Set(["r1", "r3"]), NOW).map((u) => u.id)).toEqual(["r2"]);
  });
  it("one still running (younger than the 6-minute grace — the route's maxDuration is 5) is not shown", () => {
    expect(unfinishedRequests([R("r1", "h", "2026-11-21T11:57:00Z")], new Set(), NOW)).toEqual([]);
  });
  it("never returns the hash", () => {
    expect(JSON.stringify(unfinishedRequests([R("r1", "secret-hash", "2026-11-21T10:00:00Z")], new Set(), NOW))).not.toContain("secret-hash");
  });
});

describe("GET /api/coach/remote/erasure", () => {
  const get = () => GET(new Request("http://x") as never);
  it("admins only", async () => {
    vi.mocked(resolveApiAuth).mockResolvedValue({ ...ADMIN, isAdmin: false } as never);
    expect((await get()).status).toBe(403);
  });
  it("lists the unfinished ones with who asked, and no hash", async () => {
    db.requests = [R("r1", "h-unfinished", "2026-11-01T10:00:00Z"), R("r2", "g", "2026-11-01T11:00:00Z")];
    db.completions = [{ request_id: "r2" }];
    const res = await get();
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.unfinished).toEqual([{ id: "r1", kind: "phone", hint: "phone x0123", createdAt: "2026-11-01T10:00:00Z", requestedBy: "Casey CEO" }]);
    expect(JSON.stringify(j)).not.toContain("h-unfinished");
  });
  it("a failed completion read is a 500 — never 'none finished', which would flag every erasure", async () => {
    db.requests = [R("r1", "h", "2026-11-01T10:00:00Z")];
    db.completionsError = { message: "boom" };
    expect((await get()).status).toBe(500);
  });
});

describe("day plans (0322)", () => {
  const PLAN = (id: number) => ({ plan_id: id, rep_id: "ceo", day: "2026-11-20" });
  it("find lists the plans that mention the customer — rep and day only, never the plan's words", async () => {
    db.plans = [PLAN(7)];
    const body = await (await POST(post({ action: "find", kind: "phone", value: "5550100123" }))).json();
    expect(body.dayPlans).toEqual([{ id: 7, repName: "Casey CEO", day: "2026-11-20" }]);
    expect(JSON.stringify(body.dayPlans)).not.toMatch(/dump|plan"|what/);
  });
  it("erase: confirmed plans first (the identifier as searched), then the calls", async () => {
    db.plans = [PLAN(7)];
    const r = await POST(post({ action: "erase", kind: "phone", value: "+1 555 010 0123", sessionIds: ["s1"], dayPlanIds: [7] }));
    expect(r.status).toBe(200);
    expect(db.log.slice(-2)).toEqual(["rpc:rss_erase_day_plans", "rpc:rss_erase_sessions"]);
    expect(db.planArgs).toMatchObject({ p_plans: [7], p_kind: "phone", p_value: "5550100123", p_complete: false });
  });
  it("a customer only in a day plan: erased, and the plan step completes the request", async () => {
    db.matches = [];
    db.plans = [PLAN(7)];
    const j = await (await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: [], dayPlanIds: [7] }))).json();
    expect(j).toMatchObject({ erased: 0, plansErased: 1 });
    expect(db.planArgs).toMatchObject({ p_complete: true });
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
  });
  it("a plan the search did not return is refused, and nothing is written", async () => {
    db.plans = [PLAN(7)];
    expect((await POST(post({ action: "erase", kind: "phone", value: "5550100123", sessionIds: ["s1"], dayPlanIds: [8] }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
});

describe("pipeline prospects (0323)", () => {
  const PR = { prospect_id: "p9", rep_id: "ceo", name: "Betty Ross", organization: "Ross Bakery" };
  it("find lists matching prospects by name so the admin can tell them apart", async () => {
    db.prospects = [PR];
    const body = await (await POST(post({ action: "find", kind: "client_label", value: "Betty Ross" }))).json();
    expect(body.prospects).toEqual([{ id: "p9", repName: "Casey CEO", name: "Betty Ross", organization: "Ross Bakery" }]);
  });
  it("plans, then prospects, then calls; only the last step before the calls' own completes nothing", async () => {
    db.plans = [{ plan_id: 7, rep_id: "ceo", day: "2026-11-20" }];
    db.prospects = [PR];
    expect((await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"], dayPlanIds: [7], prospectIds: ["p9"] }))).status).toBe(200);
    expect(db.log.slice(-3)).toEqual(["rpc:rss_erase_day_plans", "rpc:rss_erase_prospects", "rpc:rss_erase_sessions"]);
    expect(db.planArgs).toMatchObject({ p_complete: false });
    expect(db.prospectArgs).toMatchObject({ p_prospects: ["p9"], p_complete: false });
  });
  it("only a prospect (no call, no plan): erased, and it completes the request", async () => {
    db.matches = [];
    db.prospects = [PR];
    const j = await (await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: [], prospectIds: ["p9"] }))).json();
    expect(j).toMatchObject({ erased: 0, prospectsErased: 1 });
    expect(db.prospectArgs).toMatchObject({ p_complete: true });
  });
  it("a prospect the search did not return is refused, nothing written", async () => {
    db.prospects = [PR];
    expect((await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"], prospectIds: ["other"] }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
  // 0370: contacts and accounts that mention the customer — shown, confirmed, erased in the same request.
  const PEOPLE = [{ entity: "contact", id: "c1", name: "Betty Ross", detail: "Owner" }, { entity: "account", id: "a1", name: "Ross Plumbing", detail: null }];
  it("find lists matching contacts and accounts by name", async () => {
    db.people = PEOPLE;
    const j = await (await POST(post({ action: "find", kind: "client_label", value: "Betty Ross" }))).json();
    expect(j.contacts).toEqual([{ id: "c1", name: "Betty Ross", title: "Owner" }]);
    expect(j.accounts).toEqual([{ id: "a1", name: "Ross Plumbing" }]);
  });
  it("only contacts and accounts (no call): erased with the identifier as searched, and that step completes the request", async () => {
    db.matches = [];
    db.people = PEOPLE;
    const j = await (await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: [], contactIds: ["c1"], accountIds: ["a1"] }))).json();
    expect(j).toMatchObject({ erased: 0, peopleErased: 2 });
    expect(db.peopleArgs).toMatchObject({ p_contacts: ["c1"], p_accounts: ["a1"], p_complete: true });
  });
  it("with calls too, the contacts step completes nothing — the calls' own step does", async () => {
    db.people = PEOPLE;
    await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"], contactIds: ["c1"] }));
    expect(db.peopleArgs).toMatchObject({ p_complete: false });
    expect(db.log.indexOf("rpc:rss_erase_contacts")).toBeLessThan(db.log.lastIndexOf("rpc:rss_erase_sessions"));
  });
  it("a prospect step before a contacts step doesn't complete the request", async () => {
    db.matches = [];
    db.prospects = [PR];
    db.people = PEOPLE;
    await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: [], prospectIds: ["p9"], contactIds: ["c1"] }));
    expect(db.prospectArgs).toMatchObject({ p_complete: false });
    expect(db.peopleArgs).toMatchObject({ p_complete: true });
  });
  it("a contact or account the search did not return is refused, nothing written", async () => {
    db.people = PEOPLE;
    expect((await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"], contactIds: ["zz"] }))).status).toBe(400);
    expect((await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"], accountIds: ["zz"] }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
});

// 0456: deal and account briefs whose AI text names the customer (§3.1.1 point 2) — listed by find, deleted by erase.
describe("briefs that name the customer (0456)", () => {
  const BRIEFS = [
    { entity: "deal", brief_id: 7, subject_id: "p1", subject_name: "Ross renovation" },
    { entity: "account", brief_id: 9, subject_id: "a1", subject_name: "Ross Plumbing" },
  ];
  it("find lists them by the deal's or account's name, never the brief's text", async () => {
    db.briefs = BRIEFS;
    const j = await (await POST(post({ action: "find", kind: "client_label", value: "Betty Ross" }))).json();
    expect(j.briefs).toEqual([{ entity: "deal", name: "Ross renovation" }, { entity: "account", name: "Ross Plumbing" }]);
  });
  it("erase deletes them with the identifier as searched, before any step that can complete the request", async () => {
    db.briefs = BRIEFS;
    db.plans = [{ plan_id: 4, rep_id: "rep1", day: "2026-11-20" }];
    const j = await (await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"], dayPlanIds: [4] }))).json();
    expect(j.briefsErased).toBe(2);
    expect(db.briefArgs).toMatchObject({ p_kind: "client_label", p_value: "betty ross", p_complete: false });
    expect(db.log.indexOf("rpc:rss_erase_brief_mentions")).toBeLessThan(db.log.indexOf("rpc:rss_erase_day_plans"));
    expect(db.log.indexOf("rpc:rss_erase_brief_mentions")).toBeLessThan(db.log.lastIndexOf("rpc:rss_erase_sessions"));
  });
  it("a customer named only in briefs can be erased, and that step completes the request", async () => {
    db.matches = [];
    db.briefs = BRIEFS;
    const res = await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: [] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ erased: 0, briefsErased: 2 });
    expect(db.briefArgs).toMatchObject({ p_complete: true });
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
  });
  it("with nothing picked and no briefs, erase is still refused and nothing is written", async () => {
    db.matches = [];
    expect((await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: [] }))).status).toBe(400);
    expect(db.inserts).toEqual([]);
  });
  it("a failed brief step stops before the calls are erased (safe to repeat)", async () => {
    db.briefError = { message: "boom" };
    const res = await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"] }));
    expect(res.status).toBe(500);
    expect(db.log).not.toContain("rpc:rss_erase_sessions");
  });
  it("before 0456 is applied, erasure works as before and skips the brief step", async () => {
    db.briefsMissing = true;
    const res = await POST(post({ action: "erase", kind: "client_label", value: "Betty Ross", sessionIds: ["s1"] }));
    expect(res.status).toBe(200);
    expect(db.log).not.toContain("rpc:rss_erase_brief_mentions");
  });
});
