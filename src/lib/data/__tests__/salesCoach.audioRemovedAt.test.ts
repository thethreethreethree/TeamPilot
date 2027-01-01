import { describe, it, expect, vi } from "vitest";

/**
 * Cross-exam round 67 (surviving mutation M29): every writer's early refusal of a removed recording (upload, sign) reads
 * session.audioRemovedAt, so the session read must carry coaching_sessions.audio_removed_at across, and an unmarked call
 * must read as null (not undefined), or a removed call would take a recording again before the database refuses it.
 */
let ROW: Record<string, unknown> | null = null;
function client() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "maybeSingle"]) q[m] = () => q;
  (q as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve({ data: ROW, error: null });
  return { from: () => q };
}
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));
import { getSession } from "../salesCoach";

const SID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const base = { id: SID, company_id: "co1", agent_id: "u1", context: "phone", status: "ended", started_at: "2027-01-01T10:00:00.000Z" };

describe("getSession carries the recording-removed mark", () => {
  it("a marked call reads with its audioRemovedAt", async () => {
    ROW = { ...base, audio_removed_at: "2027-01-01T21:00:00.000Z" };
    expect((await getSession(SID))?.audioRemovedAt).toBe("2027-01-01T21:00:00.000Z");
  });
  it("an unmarked call reads as null", async () => {
    ROW = { ...base, audio_removed_at: null };
    expect((await getSession(SID))?.audioRemovedAt).toBeNull();
    ROW = { ...base };
    expect((await getSession(SID))?.audioRemovedAt).toBeNull();
  });
});
