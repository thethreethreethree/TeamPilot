import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The manager's dispute queue, and the reply that closes one.
 *
 * Three things must hold and each fails silently if it does not:
 *   1. Managers only, BOTH verbs. A rep who could answer could close their own complaint.
 *   2. A reply writes NO points. Folding a score change into an answer makes the leaderboard
 *      quietly editable by whoever handles the most complaints.
 *   3. A failed read is never an empty queue — "no disputes" is an answer a manager acts on by
 *      doing nothing, which is the worst possible response to a queue that is full.
 */

// Score visibility (0401): stubbed per test; by default every score is visible to the caller.
const scoreVis = vi.hoisted(() => ({ hidden: new Set<string>() }));
vi.mock("@/lib/coach/pitchScore/scoreVisibility", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/pitchScore/scoreVisibility")>()),
  visiblePitchIds: vi.fn(async (_a: unknown, _v: string, ids: string[]) => new Set(ids.filter((i) => !scoreVis.hidden.has(String(i))))),
}));
vi.mock("@/lib/api/treeAccess", () => ({
  // RSS Phase 0 step 8: pass-through here (not on the tree); the tree refusal has its own cases.
  treeAllowsRepChecked: vi.fn(async () => true),
  treeFilterReps: vi.fn(async (_req: unknown, ids: readonly string[]) => [...ids]), treeFilterRepsChecked: vi.fn(async (_req: unknown, ids: readonly string[]) => [...ids]),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/coach/remote/teamScope", () => ({ teamFromRequest: vi.fn() }));
// 0337: no hidden calls unless a test says so; the verdict itself is tested in hidePhrases.test.ts.
const hide = vi.hoisted(() => ({ ids: new Set<string>(), fail: false }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenInCompanyFrom: vi.fn(async () => {
    if (hide.fail) throw new Error("boom");
    return hide.ids;
  }),
}));
vi.mock("@/lib/api/requireSalesCoachManager", async () => (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn()));
vi.mock("@/lib/coach/pitchScore/readDisputes", () => ({ readDisputes: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: vi.fn(() => null) }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyDisputeAnswered: vi.fn(async () => true) }));

import { createAdminClient } from "@/lib/supabase/admin";
import { requireSalesCoachManager } from "@/lib/api/requireSalesCoachManager";
import { readDisputes } from "@/lib/coach/pitchScore/readDisputes";
import { teamFromRequest } from "@/lib/coach/remote/teamScope";
import { rateLimit } from "@/lib/api/rateLimit";
import { GET, POST, AnswerSchema } from "../route";
import { treeFilterRepsChecked } from "@/lib/api/treeAccess";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;
const PITCH_ID = "11111111-1111-4111-8111-111111111111";

let inserted: Record<string, unknown> | null;
let insertError: { message: string } | null;

const setDb = (opts: { pitch?: unknown; readError?: { message: string } | null } = {}) => {
  inserted = null;
  insertError = null;
  asMock(createAdminClient).mockReturnValue({
    from: (table: string) => {
      if (table === "pitch_scores") {
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.eq = () => chain;
        chain.maybeSingle = async () => ({
          data: "pitch" in opts ? opts.pitch : { id: PITCH_ID, rep_id: "rep1", company_id: "c1" },
          error: opts.readError ?? null,
        });
        return chain;
      }
      if (table === "pitch_scores_by_channel") {
        // 0301 channel per pitch: p-door is in person, p-phone a phone call.
        const chain: Record<string, unknown> = {};
        chain.select = () => chain;
        chain.eq = () => chain;
        chain.in = async () => ({ data: [{ id: "p-door", channel: "in_person" }, { id: "p-phone", channel: "phone" }], error: null });
        return chain;
      }
      return {
        insert: async (row: Record<string, unknown>) => {
          inserted = row;
          return { error: insertError };
        },
      };
    },
  });
};

const getReq = (qs = "") =>
  ({ nextUrl: { searchParams: new URLSearchParams(qs) }, headers: new Headers() }) as unknown as Parameters<typeof GET>[0];

const postReq = (body: unknown) =>
  ({ json: async () => body, headers: new Headers() }) as unknown as Parameters<typeof POST>[0];

const GOOD = { pitchId: PITCH_ID, note: "Listened again — the objection was real, re-scoring." };

beforeEach(() => {
  vi.clearAllMocks();
  asMock(rateLimit).mockReturnValue(null);
  asMock(requireSalesCoachManager).mockResolvedValue({ userId: "mgr1", companyId: "c1" });
  asMock(readDisputes).mockResolvedValue([]);
  setDb();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("managers only, both verbs", () => {
  it("403s a non-manager on GET, and reads nothing", async () => {
    asMock(requireSalesCoachManager).mockResolvedValue(null);
    expect((await GET(getReq())).status).toBe(403);
    expect(readDisputes).not.toHaveBeenCalled();
  });

  it("403s a non-manager on POST, and writes nothing", async () => {
    // A rep who could answer could close their own complaint, and the queue would mean nothing.
    asMock(requireSalesCoachManager).mockResolvedValue(null);
    expect((await POST(postReq(GOOD))).status).toBe(403);
    expect(inserted).toBeNull();
  });

  it("scopes the queue to the MANAGER'S company, never one from the request", async () => {
    await GET(getReq("companyId=someone-elses"));
    expect(asMock(readDisputes).mock.calls[0]![0]).toMatchObject({ companyId: "c1" });
  });
});

describe("GET — the queue", () => {
  it("returns the open disputes", async () => {
    asMock(readDisputes).mockResolvedValue([{ id: "d1", pitchId: "p-door", repId: "rep1", note: "wrong", open: true }]);
    const body = await (await GET(getReq())).json();
    expect(body.disputes).toHaveLength(1);
  });

  it("each module's queue holds its own calls' disputes (Remote Sales separate from Sales Coach)", async () => {
    const both = [
      { id: "d1", pitchId: "p-door", repId: "rep1", note: "door", open: true },
      { id: "d2", pitchId: "p-phone", repId: "rep1", note: "phone", open: true },
    ];
    asMock(readDisputes).mockResolvedValue(both);
    const sales = await (await GET(getReq())).json();
    expect(sales.disputes.map((d: { id: string }) => d.id)).toEqual(["d1"]);
    asMock(readDisputes).mockResolvedValue(both);
    const remote = await (await GET(getReq("module=remote_sales"))).json();
    expect(remote.disputes.map((d: { id: string }) => d.id)).toEqual(["d2"]);
  });

  it("a dispute on a call a company phrase hid from this manager leaves the queue (0337)", async () => {
    asMock(readDisputes).mockResolvedValue([
      { id: "d1", pitchId: "p-door", repId: "rep1", note: "a", open: true, sessionId: "s-hidden" },
      { id: "d3", pitchId: "p-door", repId: "rep1", note: "b", open: true, sessionId: "s-ok" },
    ]);
    hide.ids = new Set(["s-hidden"]);
    const body = await (await GET(getReq())).json();
    hide.ids = new Set();
    expect(body.disputes.map((d: { id: string }) => d.id)).toEqual(["d3"]);
  });
  it("a failed hide check is a 500, not a queue that might show a hidden call (0337)", async () => {
    asMock(readDisputes).mockResolvedValue([{ id: "d1", pitchId: "p-door", repId: "rep1", note: "a", open: true }]);
    hide.fail = true;
    const res = await GET(getReq());
    hide.fail = false;
    expect(res.status).toBe(500);
  });

  it("500s rather than showing an empty queue when the read fails", async () => {
    asMock(readDisputes).mockResolvedValue(null);
    const res = await GET(getReq());
    expect(res.status).toBe(500);
    expect((await res.json()).disputes).toBeUndefined();
  });

  it("passes the rep filter and the answered flag through", async () => {
    await GET(getReq("repId=rep9&includeAnswered=1"));
    expect(asMock(readDisputes).mock.calls[0]![0]).toMatchObject({
      repId: "rep9",
      includeAnswered: true,
    });
  });

  it("defaults to open-only", async () => {
    await GET(getReq());
    expect(asMock(readDisputes).mock.calls[0]![0].includeAnswered).toBe(false);
  });
});

describe("POST — the reply", () => {
  it("appends an answer event", async () => {
    const res = await POST(postReq(GOOD));
    expect(res.status).toBe(200);
    expect(inserted).toMatchObject({
      company_id: "c1",
      actor: "mgr1",
      kind: "coach.pitch_score_answered",
      subject: `pitch:${PITCH_ID}`,
    });
  });

  it("writes NO score fields — a reply is not a re-score", async () => {
    await POST(postReq(GOOD));
    const payload = inserted!.payload as Record<string, unknown>;
    for (const forbidden of ["total", "base", "bonus", "violations", "points", "qualifying", "grade"]) {
      expect(payload[forbidden]).toBeUndefined();
    }
  });

  it("records the rep the score belongs to, taken from the PITCH not the request", async () => {
    await POST(postReq({ ...GOOD, repId: "an-attacker-chose-this" }));
    expect((inserted!.payload as Record<string, unknown>).rep_id).toBe("rep1");
  });

  it("has no field through which a caller could name the rep", () => {
    // Found by mutation: the behavioural test above passes even against a route that reads
    // body.repId, because zod strips the key before the route sees it. Real protection, but it
    // lives in the SCHEMA — so it is asserted there. Adding repId here breaks this deliberately.
    expect(Object.keys(AnswerSchema.shape).sort()).toEqual(["itemId", "note", "pitchId"]);
  });

  it("answers a specific item when given one", async () => {
    await POST(postReq({ ...GOOD, itemId: "deliv.tone" }));
    expect(inserted!.payload).toMatchObject({ item_id: "deliv.tone" });
  });

  it("404s a pitch in another tenant, and writes nothing", async () => {
    // events is filtered by company on the way OUT; a WRITE has to prove the tenant on the way IN,
    // or a manager could answer into another company by guessing a uuid.
    setDb({ pitch: { id: PITCH_ID, rep_id: "x", company_id: "other-co" } });
    expect((await POST(postReq(GOOD))).status).toBe(404);
    expect(inserted).toBeNull();
  });

  it("404s a pitch that does not exist", async () => {
    setDb({ pitch: null });
    expect((await POST(postReq(GOOD))).status).toBe(404);
  });

  it("500s, not 404s, when the pitch read itself fails", async () => {
    setDb({ readError: { message: "connection reset" } });
    expect((await POST(postReq(GOOD))).status).toBe(500);
    expect(inserted).toBeNull();
  });
});

describe("a reply that was not saved is never reported as sent", () => {
  it("500s when the insert fails", async () => {
    setDb();
    insertError = { message: "new row violates row-level security policy" };
    const res = await POST(postReq(GOOD));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBeUndefined();
    expect(body.error).toMatch(/not saved/i);
  });

  it("does not leak the database's message", async () => {
    setDb();
    insertError = { message: "new row violates row-level security policy for table events" };
    const body = await (await POST(postReq(GOOD))).json();
    expect(JSON.stringify(body)).not.toMatch(/row-level security|table events/i);
    expect(console.error).toHaveBeenCalled();
  });
});

describe("validation and limits", () => {
  it("rejects an empty reply", async () => {
    expect((await POST(postReq({ pitchId: PITCH_ID, note: "  " }))).status).toBeGreaterThanOrEqual(400);
    expect(inserted).toBeNull();
  });

  it("rejects a non-uuid pitch id", async () => {
    expect((await POST(postReq({ pitchId: "nope", note: "hi" }))).status).toBeGreaterThanOrEqual(400);
  });

  it("honours the rate limiter before checking anything", async () => {
    asMock(rateLimit).mockReturnValue(new Response(null, { status: 429 }));
    expect((await GET(getReq())).status).toBe(429);
    expect(requireSalesCoachManager).not.toHaveBeenCalled();
  });
});

describe("F15.21 — the rep hears the answer", () => {
  it("a saved answer notifies the rep whose score it is", async () => {
    const { notifyDisputeAnswered } = await import("@/lib/coach/gamification/notify");
    const res = await POST(postReq(GOOD));
    expect(res.status).toBe(200);
    expect(notifyDisputeAnswered).toHaveBeenCalledWith(expect.objectContaining({ repId: "rep1", managerId: "mgr1", pitchId: PITCH_ID }));
  });

  it("a failed answer notifies nobody — the rep must not be told about a reply that does not exist", async () => {
    const { notifyDisputeAnswered } = await import("@/lib/coach/gamification/notify");
    insertError = { message: "boom" };
    // setDb resets insertError, so set it after the db is in place.
    const res = await POST(postReq(GOOD));
    expect(res.status).toBe(500);
    expect(notifyDisputeAnswered).not.toHaveBeenCalled();
  });

  it("a reply on an erased call is a 410 with the plain sentence, not 'try again', and notifies nobody (supervisor round 73)", async () => {
    const { notifyDisputeAnswered } = await import("@/lib/coach/gamification/notify");
    insertError = { message: "RSS: call erased — this call's words were erased on request" };
    const res = await POST(postReq(GOOD));
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "This call was erased at a customer's request, so nothing can be added to it.", erased: true });
    expect(notifyDisputeAnswered).not.toHaveBeenCalled();
  });
});

describe("GET — one manager's team (?team=, 2026-12-06)", () => {
  it("keeps only the team's reps' disputes; without ?team= the scope isn't asked", async () => {
    asMock(readDisputes).mockResolvedValue([
      { id: "d1", pitchId: "p-door", repId: "rep1", note: "a", open: true },
      { id: "d2", pitchId: "p-door", repId: "rep2", note: "b", open: true },
    ]);
    asMock(teamFromRequest).mockResolvedValue({ ok: true, members: new Set(["rep2"]) });
    const body = await (await GET(getReq("team=11111111-1111-4111-8111-111111111112"))).json();
    expect(body.disputes.map((d: { id: string }) => d.id)).toEqual(["d2"]);
    asMock(teamFromRequest).mockClear();
    await GET(getReq());
    expect(teamFromRequest).not.toHaveBeenCalled();
  });
  it("a refused team is refused, never an empty queue", async () => {
    asMock(teamFromRequest).mockResolvedValue({ ok: false, status: 404, error: "Team not found." });
    expect((await GET(getReq("team=x"))).status).toBe(404);
    expect(readDisputes).not.toHaveBeenCalled();
  });
  it("a failed tree check is a 503, not an empty queue (review 2026-12-14)", async () => {
    asMock(readDisputes).mockResolvedValue([{ id: "d1", pitchId: "p-door", repId: "rep1", note: "wrong", open: true }]);
    asMock(treeFilterRepsChecked).mockResolvedValueOnce(null);
    expect((await GET(getReq())).status).toBe(503);
  });
});
