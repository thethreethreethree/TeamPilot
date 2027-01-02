import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Supervisor round 80: a deal whose calls a SMART tracker never read (0561, 0627: the AI read failed or didn't run for
 * it) is named under `unread` for that tracker, so Win/Loss leaves it out of "not mentioned" instead of counting a deal
 * nobody read. A call read for the tracker (even if another one was left unread) is compared as before.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => ({ userId: "rep1", companyId: "co1" })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const st = vi.hoisted(() => ({ tables: {} as Record<string, unknown[]>, failScans: false }));
vi.mock("@/lib/api/callerScopedDb", () => ({
  callerScopedDb: () => ({
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      let keep: (r: { erased_at?: unknown }) => boolean = () => true;
      for (const m of ["select", "in", "order", "eq", "is"]) q[m] = () => q;
      q.not = (col: string, op: string, v: unknown) => (col === "erased_at" && op === "is" && v === null && (keep = (r) => r.erased_at != null), q);
      const res = () => (t === "smart_tracker_scans" && st.failScans ? { data: null, error: { message: "scans down" } } : { data: (st.tables[t] ?? []).filter((r) => keep(r as { erased_at?: unknown })), error: null });
      q.range = async (from: number) => (from > 0 ? { data: [], error: null } : res());
      q.then = (r: (v: unknown) => unknown) => r(res());
      return q;
    },
  }),
}));
vi.mock("@/lib/coach/remote/prospects", () => ({ listProspects: vi.fn(async () => ["p-won", "p-unread", "p-other", "p-read"].map((id) => ({ id, status: id === "p-won" ? "won" : "lost" }))) }));

import { GET } from "../route";
import { byMention } from "@/lib/coach/remote/winLoss";

beforeEach(() => {
  st.failScans = false;
  st.tables = {
    coaching_sessions: [],
    remote_prospect_calls: [{ id: 1, prospect_id: "p-won", session_id: "s1" }, { id: 2, prospect_id: "p-unread", session_id: "s2" }, { id: 3, prospect_id: "p-other", session_id: "s3" }, { id: 4, prospect_id: "p-read", session_id: "s4" }],
    session_interaction_stats: ["s1", "s2", "s3", "s4"].map((session_id, i) => ({ id: i + 1, session_id, transcript_version: 1 })),
    tracker_hits: [{ id: 1, session_id: "s1", tracker_id: "t-smart", transcript_version: 1 }, { id: 2, session_id: "s1", tracker_id: "t-kw", transcript_version: 1 }],
    keyword_trackers: [{ id: "t-smart", name: "Locked in", kind: "smart" }, { id: "t-kw", name: "Pricing", kind: "keyword" }],
    smart_tracker_scans: [
      { id: 1, session_id: "s2", ok: false, unread_tracker_ids: null }, // not read for any smart tracker
      { id: 2, session_id: "s3", ok: false, unread_tracker_ids: ["t-elsewhere"] }, // read for t-smart
      { id: 3, session_id: "s4", ok: false, unread_tracker_ids: null },
      { id: 4, session_id: "s4", ok: true, unread_tracker_ids: null }, // a later read worked
    ],
  };
});


describe("cross-exam 81", () => {
  it("a deal with one call read (no hit) and one call never read for the smart tracker is still compared as 'not mentioned' — a verdict that rests partly on an unread call", async () => {
    st.tables.remote_prospect_calls!.push({ id: 5, prospect_id: "p-read", session_id: "s5" });
    st.tables.session_interaction_stats!.push({ id: 5, session_id: "s5", transcript_version: 1 });
    st.tables.smart_tracker_scans!.push({ id: 5, session_id: "s5", ok: false, unread_tracker_ids: null });
    const j = await (await GET(new Request("http://t/x") as never)).json();
    // p-read: s4 read, s5 never read for t-smart. Its "not mentioned" is only half known.
    expect(j.unread["Locked in"] ?? []).toContain("p-read");
  });
  it("two trackers sharing a name: a smart one's unread list hides deals from the keyword one's 'not mentioned'", async () => {
    st.tables.keyword_trackers = [{ id: "t-smart", name: "Pricing", kind: "smart" }, { id: "t-kw", name: "Pricing", kind: "keyword" }];
    st.tables.tracker_hits = [{ id: 1, session_id: "s1", tracker_id: "t-smart", transcript_version: 1 }, { id: 2, session_id: "s3", tracker_id: "t-kw", transcript_version: 1 }];
    const j = await (await GET(new Request("http://t/x") as never)).json();
    const ps = ["p-won", "p-unread", "p-other", "p-read"].map((id) => ({ id, status: id === "p-won" ? "won" : "lost" })) as never;
    const row = byMention(ps, j.mentions, 5, new Set(j.withCalls as string[]), j.unread).find((r) => r.tracker === "Pricing")!;
    // p-unread's call s2 WAS read by the keyword "Pricing" (keyword scans always run) and it wasn't said: it belongs in Not mentioned.
    expect(row.notMentioned.ids).toContain("p-unread");
  });
});
