import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 51 proof tests for the backfill's beingScored handling (setup copied from route.test.ts).
 */

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => DB) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: vi.fn(() => null) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/supabase/paginate", () => ({ fetchAllPaged: vi.fn() }));
vi.mock("@/lib/coach/v5/skillAccess", () => ({ isSalesCoachManager: vi.fn(() => true) }));
// ?team= (2026-12-06): the scope itself is teamScope's, tested there; here only that the backlog narrows to it.
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn(async () => ({ ok: true, members: null })) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/treeAccess", () => ({ treeAllowsRepChecked: vi.fn(async () => true) }));
// The run claim a press of Score this pitch takes (review round 50): free unless a test holds a call's key.
const runClaim = vi.hoisted(() => ({ held: new Set<string>(), asked: [] as string[] }));
vi.mock("@/lib/api/aiRunClaim", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/aiRunClaim")>()),
  claimServerRun: vi.fn(async (a: { key: string }) => {
    runClaim.asked.push(a.key);
    return runClaim.held.has(a.key) ? null : async () => {};
  }),
}));
vi.mock("@/lib/coach/pitchScore/scoreSession", async () => {
  const actual = await vi.importActual<typeof import("@/lib/coach/pitchScore/scoreSession")>(
    "@/lib/coach/pitchScore/scoreSession"
  );
  return { ...actual, scoreSession: vi.fn() };
});

import { fetchAllPaged } from "@/lib/supabase/paginate";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { isSalesCoachManager } from "@/lib/coach/v5/skillAccess";
import { scoreSession } from "@/lib/coach/pitchScore/scoreSession";
import { POST } from "../route";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

/** Only the profile read goes through the client here; the two list reads go through fetchAllPaged. */
const DB = {
  auth: { getUser: vi.fn(async () => ({ data: { user: { id: "mgr1" } } })) },
  from: vi.fn(() => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: { role: "CEO", company_id: "co1", sales_coach_role: "manager" },
        }),
      }),
    }),
  })),
};

const req = (offset = 0, skip: string[] = []) =>
  new Request(`http://t/api?offset=${offset}${skip.length ? `&skip=${skip.join(",")}` : ""}`, { method: "POST" }) as never;

/**
 * `fetchAllPaged` is called twice per resolve (scored ids, then candidate sessions) and, for the GET count, a
 * third time: the rep's transcript lines per candidate (`repLines`, default one line for every session, so a
 * test that is not about rep speech is not changed by it).
 */
const shortSessions = new Set<string>();
/** When a candidate ended (default: null — an old row, or long enough ago not to matter). */
const endedAt = new Map<string, string>();
/** Whose call each candidate is (default: rep1). */
let agentOf = new Map<string, string>();
const lineText = (id: string) => Array.from({ length: shortSessions.has(id) ? 5 : 100 }, (_, i) => `w${i}`).join(" ");

const serve = (scoredIds: string[], sessionIds: string[], repLines?: string[]) => {
  asMock(fetchAllPaged).mockReset();
  asMock(fetchAllPaged)
    .mockImplementationOnce(async () => scoredIds.map((id) => ({ session_id: id })))
    .mockImplementationOnce(async () => sessionIds.map((id) => ({ id, ended_at: endedAt.get(id) ?? null, agent_id: agentOf.get(id) ?? "rep1" })))
    // Each rep line carries 100 words by default — a real call's worth, over D5's floor (scoringFloor.test.ts).
    .mockImplementationOnce(async () => (repLines ?? sessionIds).map((id) => ({ session_id: id, text: lineText(id) })));
};

const scored = () => ({ ok: true as const, pitchId: "p", alreadyScored: false });

beforeEach(() => {
  vi.clearAllMocks();
  asMock(isSalesCoachManager).mockReturnValue(true);
  DB.auth.getUser.mockResolvedValue({ data: { user: { id: "mgr1" } } });
  asMock(teamFromRequest).mockResolvedValue({ ok: true, members: null });
  agentOf = new Map();
});


describe("cx51: recordings another run is grading", () => {
  it("B6: a full batch that meets only those still moves, and says there is more", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `s${i + 1}`);
    serve([], ids);
    asMock(scoreSession).mockResolvedValue(scored());
    for (const id of ids.slice(0, 8)) runClaim.held.add(`pitch_score:${id}`);
    try {
      const body = (await (await POST(req(0))).json()) as { beingScored: number; nextOffset: number; more: boolean; skip: string[] };
      expect(body.beingScored).toBe(8);
      // Sent back by id, not stepped over by count (cross-exam round 51).
      expect(body.skip).toEqual(ids.slice(0, 8));
      expect(body.nextOffset).toBe(0);
      expect(body.more).toBe(true);
      // The next pass, with those ids sent back, reaches the two behind them.
      serve([], ids);
      const next = (await (await POST(req(body.nextOffset, body.skip))).json()) as { scored: number; more: boolean };
      expect(next.scored).toBe(2);
      expect(next.more).toBe(false);
    } finally {
      runClaim.held.clear();
    }
  });

  it("ids sent back are kept on the next pass along with the new ones, so a third pass still leaves both out", async () => {
    const ids = ["s1", "s2", "s3"];
    asMock(scoreSession).mockResolvedValue(scored());
    serve([], ids);
    runClaim.held.add("pitch_score:s1");
    runClaim.held.add("pitch_score:s2");
    try {
      // Pass 2 sends s1 back; s2 (still being graded) is met now.
      const p2 = (await (await POST(req(0, ["s1"]))).json()) as { skip: string[]; scored: number };
      expect(p2.skip).toEqual(["s1", "s2"]);
      expect(p2.scored).toBe(1);
      expect(asMock(scoreSession).mock.calls.map((c) => (c[0] as { sessionId: string }).sessionId)).toEqual(["s3"]);
    } finally {
      runClaim.held.clear();
    }
  });
  it("a recording skipped as being graded, which that run then scores, pushes the window past a real unscored one", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `s${i + 1}`);
    asMock(scoreSession).mockResolvedValue(scored());
    // Pass 1: s1 is being graded by a press; s2..s8 are scored here.
    serve([], ids);
    runClaim.held.add("pitch_score:s1");
    const p1 = (await (await POST(req(0))).json()) as { nextOffset: number; more: boolean; skip: string[] };
    runClaim.held.clear();
    // Between passes the press stored s1's score, so it leaves the candidate list.
    serve(ids.slice(0, 8), ids);
    expect(p1.more).toBe(true);
    await POST(req(p1.nextOffset, p1.skip));
    const graded = asMock(scoreSession).mock.calls.map((c) => (c[0] as { sessionId: string }).sessionId);
    expect(graded).toContain("s9");
    expect(graded).toContain("s10");
  });
});
