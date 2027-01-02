import { describe, it, expect, vi } from "vitest";

// Cross-exam round 78: the switched-off read failing must fail the scan (null), as the live read does. Ignoring its error reads the call
// for the live trackers only and records it read, so a play's switched-off message counts a miss it never had.
const ai = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock("@/lib/claude", () => ({ smartTrackerCoach: vi.fn(async (a: unknown) => (ai.calls.push(a), { text: '{"hits":[]}', suppressed: false })) }));
vi.mock("../engage/agents", () => ({ fireTrackerAgents: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => { throw new Error("tests pass a client"); } }));
import { scanSmartTrackers } from "../smartTrackerScan";

const S = { id: "s1", company_id: "co1", agent_id: "rep1", context: "phone", session_kind: "sales", started_at: "2026-11-15T10:00:00.000Z", audio_started_at: null };
const LIVE = { id: "t1", name: "Locked in", phrases: ["We're locked into a contract"], side: "customer", kind: "smart", active: true, deactivated_at: null };
const SEGS = [{ speaker: "customer", text: "Our deal ends in June", seq: 3, spoken_at: "2026-11-15T10:01:05.000Z", version: 2 }];

function fake() {
  const scans: unknown[] = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    const own: { active?: boolean } = {};
    for (const m of ["select", "order", "range", "limit", "gt"]) b[m] = () => b;
    b.eq = (k: string, v: unknown) => (k === "active" && (own.active = v as boolean), b);
    b.maybeSingle = async () => ({ data: table === "companies" ? { timezone: "UTC" } : S, error: null });
    b.then = (res: (v: unknown) => unknown) =>
      res(
        table === "keyword_trackers"
          ? own.active === false
            ? { data: null, error: { message: "switched-off read down" } }
            : { data: [LIVE], error: null }
          : table === "tracker_hits"
            ? { data: [], error: null }
            : { data: SEGS, error: null },
      );
    b.insert = async (rows: unknown) => (table === "smart_tracker_scans" && scans.push(rows), { error: null });
    return b;
  };
  return { db: { from } as never, scans };
}

describe("the switched-off tracker read fails", () => {
  it("the scan fails (null), makes no AI call and records no read", async () => {
    const { db, scans } = fake();
    expect(await scanSmartTrackers("s1", db)).toBeNull();
    expect(ai.calls).toEqual([]);
    expect(JSON.stringify(scans)).not.toMatch(/"ok"|"read"/);
  });
});
