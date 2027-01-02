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

describe("prospects/mentions: deals a smart tracker never read (supervisor round 80)", () => {
  it("names them per smart tracker; keyword trackers and calls read for it are compared as before", async () => {
    const j = await (await GET(new Request("http://t/x") as never)).json();
    expect(j.withCalls).toEqual(["p-won", "p-unread", "p-other", "p-read"]);
    expect(j.unread).toEqual({ "Locked in": ["p-unread"] });
  });
  it("Win/Loss leaves them out of that tracker's 'not mentioned' only", async () => {
    const j = await (await GET(new Request("http://t/x") as never)).json();
    const ps = ["p-won", "p-unread", "p-other", "p-read"].map((id) => ({ id, status: id === "p-won" ? "won" : "lost" })) as never;
    const rows = byMention(ps, j.mentions, 5, new Set(j.withCalls as string[]), j.unread);
    const row = (n: string) => rows.find((r) => r.tracker === n)!;
    expect(row("Locked in").notMentioned.ids.length).toBe(2);
    expect(row("Pricing").notMentioned.ids.length).toBe(3);
    // Without the list, the unread deal would count as "not mentioned".
    expect(byMention(ps, j.mentions, 5, new Set(j.withCalls as string[])).find((r) => r.tracker === "Locked in")!.notMentioned.ids.length).toBe(3);
  });
  it("a failed read of the smart reads is a 500, never 'not mentioned'", async () => {
    st.failScans = true;
    expect((await GET(new Request("http://t/x") as never)).status).toBe(500);
  });
});
