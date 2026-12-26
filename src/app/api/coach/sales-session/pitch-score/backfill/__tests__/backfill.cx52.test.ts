import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 52: kills two survivors of the ?skip= change (setup copied from backfill.cx51.test.ts). Both pass on 357c2525e.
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

describe("cx52: the skip list's edges", () => {
  it("past MAX_SKIP ids, a recording another run is grading steps the window by count, so the next pass moves on", async () => {
    const ids = ["s1", "s2", "s3"];
    asMock(scoreSession).mockResolvedValue(scored());
    serve([], ids);
    // A full list of 100 ids sent back (recordings long since scored elsewhere), and s1 is being graded now.
    const full = Array.from({ length: 100 }, (_, i) => `old${i}`);
    runClaim.held.add("pitch_score:s1");
    try {
      const body = (await (await POST(req(0, full))).json()) as { skip: string[]; nextOffset: number; scored: number };
      expect(body.skip).toHaveLength(100);
      expect(body.skip).not.toContain("s1");
      expect(body.scored).toBe(2);
      // s1 stays in the pool (no room in the list), so the window must step over it or the next pass meets it again.
      expect(body.nextOffset).toBe(1);
    } finally {
      runClaim.held.clear();
    }
  });

  it("an id that is not a session id's shape is dropped, never sent back to fill the list", async () => {
    const ids = ["s1"];
    asMock(scoreSession).mockResolvedValue(scored());
    serve([], ids);
    const bad = encodeURIComponent("x y<script>");
    const body = (await (await POST(new Request(`http://t/api?offset=0&skip=${bad},${"z".repeat(65)}`, { method: "POST" }) as never)).json()) as { skip: string[]; nextOffset: number };
    expect(body.skip).toEqual([]);
    expect(body.nextOffset).toBe(0);
  });
});
