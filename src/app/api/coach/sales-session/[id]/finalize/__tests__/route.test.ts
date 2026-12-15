import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * POST /api/coach/sales-session/[id]/finalize — appends the live attributed transcript, then generates +
 * stores the dissect/summary/moments/pivot/intel. The boundary that makes this route distinct: it is
 * OWNER-ONLY, stricter than the usual owner-OR-manager gate. getSession returns a session for a manager too,
 * but finalize APPENDS transcript segments (what the rep "said"), so letting a manager call it would be the
 * A18 transcript-injection vector — a manager fabricating the record. This locks: 401; 404 (inaccessible);
 * 403 for a manager who can SEE the session but is NOT its rep, with NOTHING appended; and 200 for the owner.
 * The five generation engines are mocked (no LLM); appendTranscriptSegment is captured.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
// Engage E12: the call-added agents run after the reply; recorded here, not run.
const afterCalls = vi.hoisted(() => ({ n: 0 }));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => {
    afterCalls.n += 1;
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => [{ speaker: "agent", text: "Hi", seq: 0 }]),
  appendTranscriptSegment: vi.fn(async () => true),
  setSessionStatus: vi.fn(async () => ({})),
}));
vi.mock("@/lib/coach/v5/salesDissect", () => ({ runAndStoreDissect: vi.fn(async () => ({})) }));
vi.mock("@/lib/coach/v5/salesSummary", () => ({ runAndStoreSummary: vi.fn(async () => ({})) }));
vi.mock("@/lib/coach/v5/salesPivot", () => ({ runAndStorePivot: vi.fn(async () => ({})) }));
vi.mock("@/lib/coach/v5/salesMoments", () => ({ runAndStoreMoments: vi.fn(async () => []) }));
vi.mock("@/lib/coach/v5/salesIntel", () => ({ runAndStoreIntel: vi.fn(async () => ({})) }));

import { createClient } from "@/lib/supabase/server";
import { getSession, appendTranscriptSegment, setSessionStatus, getSessionTranscript } from "@/lib/data/salesCoach";
import { runAndStoreDissect } from "@/lib/coach/v5/salesDissect";
import { POST } from "../route";

// The dissect-marker idempotency read (supabase.from("events")…). Default empty = "not yet generated".
let priorDissect: unknown[] = [];
let priorReadError: { message: string } | null = null;
const setAuth = (userId: string | null) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: (t: string) => {
      if (t === "events") {
        return {
          select: () => ({
            eq: () => ({ eq: () => ({ limit: async () => (priorReadError ? { data: null, error: priorReadError } : { data: priorDissect, error: null }) }) }),
          }),
        };
      }
      throw new Error(`unexpected table ${t}`);
    },
  });
// The real getSession always fills sessionKind ("sales" by default); fixtures match it (2026-10-09, salesOnly.ts).
const setSession = (s: unknown) =>
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(s && typeof s === "object" ? { sessionKind: "sales", ...(s as object) } : s);

const ctx = { params: Promise.resolve({ id: "sess1" }) };
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
const BODY = { segments: [{ speaker: "agent", text: "Hi, thanks for your time.", seq: 0 }] };

beforeEach(() => {
  vi.clearAllMocks();
  priorDissect = []; // default: not yet generated
  priorReadError = null;
});

describe("POST /finalize — owner-only (A18 transcript-injection defense)", () => {
  it("401 unauthenticated", async () => {
    setAuth(null);
    setSession({ agentId: "rep1", context: "in_person" });
    expect((await POST(req(BODY), ctx)).status).toBe(401);
  });

  it("404 when the session isn't accessible", async () => {
    setAuth("rep1");
    setSession(null);
    expect((await POST(req(BODY), ctx)).status).toBe(404);
  });

  it("403 for a MANAGER who can see the session but isn't its rep — and appends NOTHING", async () => {
    setAuth("manager1"); // getSession returned the session (manager can view), but they are not the agent
    setSession({ agentId: "rep1", context: "in_person" });
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(403);
    // The A18 guarantee: not a single fabricated segment reached the transcript.
    expect(appendTranscriptSegment).not.toHaveBeenCalled();
  });

  it("200 for the owning rep — appends the transcript AND generates (no prior dissect)", async () => {
    setAuth("rep1");
    setSession({ agentId: "rep1", context: "in_person" });
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect(appendTranscriptSegment).toHaveBeenCalledTimes(1); // the one segment in BODY
    expect(runAndStoreDissect).toHaveBeenCalledTimes(1); // first finalize → the engines run
    // Engage E12: the call-added agents are handed to after(), not run in the reply
    expect(afterCalls.n).toBeGreaterThan(0);
  });

  it("IDEMPOTENT (finding 9): a second finalize with the dissect already generated appends but does NOT re-run the 5 engines", async () => {
    setAuth("rep1");
    setSession({ agentId: "rep1", context: "in_person" });
    priorDissect = [{ id: "e1" }]; // coach.dissect_generated already exists for this session
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).alreadyGenerated).toBe(true);
    // The transcript append is still idempotent-safe, but the expensive LLM generation is SKIPPED.
    expect(runAndStoreDissect).not.toHaveBeenCalled();
  });

  it("phone/video: Stop ends the call here, once its transcript is in — a rep who closes the tab at naming leaves no 'in progress' call (pre-Zoom review)", async () => {
    setAuth("rep1");
    setSession({ agentId: "rep1", context: "video", status: "active" });
    (setSessionStatus as unknown as ReturnType<typeof vi.fn>).mockClear();
    expect((await POST(req(BODY), ctx)).status).toBe(200);
    expect(setSessionStatus).toHaveBeenCalledWith({ sessionId: "sess1", status: "ended", actorId: "rep1" });
  });

  it("in person: the naming step still ends the session — finalize leaves its status alone", async () => {
    setAuth("rep1");
    setSession({ agentId: "rep1", context: "in_person", status: "active" });
    (setSessionStatus as unknown as ReturnType<typeof vi.fn>).mockClear();
    expect((await POST(req(BODY), ctx)).status).toBe(200);
    expect(setSessionStatus).not.toHaveBeenCalled();
  });
});

describe("POST /finalize — a failed review-marker read is not 'not generated yet' (review 2026-12-14)", () => {
  it("saves the transcript, answers deferred, and runs NO paid engine (the backfill makes the review once)", async () => {
    setAuth("rep1");
    setSession({ agentId: "rep1", context: "in_person" });
    priorReadError = { message: "db down" };
    const res = await POST(req(BODY), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).deferred).toBe(true);
    expect(appendTranscriptSegment).toHaveBeenCalled();
    expect(runAndStoreDissect).not.toHaveBeenCalled();
  });
});

describe("POST /finalize — a line that failed to save is tried once more before the review (review 2026-12-15)", () => {
  const TWO = { segments: [{ speaker: "agent", text: "Hi, thanks for your time.", seq: 0 }, { speaker: "customer", text: "Sure, go ahead.", seq: 1 }] };
  it("retries only the missing line, then the review reads the whole transcript", async () => {
    setAuth("rep1");
    setSession({ id: "sess1", agentId: "rep1", context: "door" });
    const read = getSessionTranscript as unknown as ReturnType<typeof vi.fn>;
    read
      .mockResolvedValueOnce([{ speaker: "agent", text: "Hi, thanks for your time.", seq: 0 }])
      .mockResolvedValueOnce([{ speaker: "agent", text: "Hi, thanks for your time.", seq: 0 }, { speaker: "customer", text: "Sure, go ahead.", seq: 1 }]);
    const res = await POST(req(TWO), ctx);
    expect(res.status).toBe(200);
    const seqs = (appendTranscriptSegment as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0].seq);
    expect(seqs).toEqual([0, 1, 1]);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("nothing missing is no retry and one read", async () => {
    setAuth("rep1");
    setSession({ id: "sess1", agentId: "rep1", context: "door" });
    const read = getSessionTranscript as unknown as ReturnType<typeof vi.fn>;
    read.mockResolvedValueOnce([{ speaker: "agent", text: "Hi", seq: 0 }]);
    await POST(req(BODY), ctx);
    expect((appendTranscriptSegment as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
