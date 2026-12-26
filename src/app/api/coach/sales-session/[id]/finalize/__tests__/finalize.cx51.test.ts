import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 51 (B4): a grading skipped because another run holds the call's claim is not reported as scored.
 * Setup copied from route.test.ts.
 *
 * (orig) POST /api/coach/sales-session/[id]/finalize — appends the live attributed transcript, then generates +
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
const once = vi.hoisted(() => ({ result: null as unknown }));
vi.mock("@/lib/coach/pitchScore/scoreSessionOnce", () => ({ scoreSessionOnce: vi.fn(async () => once.result) }));
vi.mock("@/lib/coach/v5/salesIntel", () => ({ runAndStoreIntel: vi.fn(async () => ({})) }));

import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/data/salesCoach";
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


describe("cx51: finalize while another run grades the call", () => {
  it("skipped (null) is pitchScored false; a real score is true", async () => {
    setAuth("rep1");
    setSession({ agentId: "rep1", context: "in_person" });
    once.result = null;
    expect(((await (await POST(req(BODY), ctx)).json()) as { pitchScored: boolean }).pitchScored).toBe(false);
    once.result = { ok: true, pitchId: "p1", alreadyScored: false };
    expect(((await (await POST(req(BODY), ctx)).json()) as { pitchScored: boolean }).pitchScored).toBe(true);
  });
});
