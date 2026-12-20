import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * GET /api/coach/sales-session/list — the session list. Previously untested. It reads via the ADMIN client
 * (bypasses RLS), so the ROUTE must scope the query itself: a non-manager rep is confined to their OWN
 * sessions (`.eq("agent_id", userId)`), while a manager sees the whole company. A regression dropping that rep
 * filter would leak every teammate's sessions to every rep. This is NOT the `?agentId=` shape INV6 guards, so
 * it needs its own lock. isSalesCoachManager is the real predicate; the query is captured to assert the scope.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
// 0337: no hidden calls unless a test says so; the verdict itself is tested in hidePhrases.test.ts.
const hide = vi.hoisted(() => ({ ids: new Set<string>(), fail: false, calls: 0 }));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({
  hiddenInCompanyFrom: vi.fn(async () => {
    hide.calls++;
    if (hide.fail) throw new Error("boom");
    return hide.ids;
  }),
}));

// 0273: the reporting tree (treeFilterReps — the database's rule); reps in `tree.out` are outside this manager's chain.
const tree = vi.hoisted(() => ({ out: new Set<string>(), fail: false }));
vi.mock("@/lib/api/treeAccess", () => ({ treeFilterRepsChecked: vi.fn(async (_r: unknown, ids: string[]) => (tree.fail ? null : ids.filter((i) => !tree.out.has(i)))) }));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "../route";

const setCaller = (userId: string | null, profile: unknown) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) }),
  });

/** Capture every .eq(col,val) on the coaching_sessions query; return an empty list so the downstream
 *  badge/signal queries (guarded by subjects.length) are skipped. */
let eqCalls: Array<{ col: string; val: unknown }>;
let notCalls: unknown[][];
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: () => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.order = () => chain;
      chain.limit = () => chain;
      chain.range = () => chain; // paged (2026-11-26)
      chain.gte = () => chain;
      chain.in = () => chain;
      chain.not = (...args: unknown[]) => {
        notCalls.push(args);
        return chain;
      };
      chain.eq = (col: string, val: unknown) => {
        eqCalls.push({ col, val });
        return chain;
      };
      chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return chain;
    },
  });

const req = () => ({ url: "https://x/api/coach/sales-session/list" }) as unknown as Parameters<typeof GET>[0];
const REP = { role: "member", company_id: "co1", sales_coach_role: null };
const MANAGER = { role: "admin", company_id: "co1", sales_coach_role: null };

beforeEach(() => {
  vi.clearAllMocks();
  tree.out = new Set();
  tree.fail = false;
  eqCalls = [];
  notCalls = [];
  mockAdmin();
});

describe("GET /list — session scope", () => {
  it("401 unauthenticated", async () => {
    setCaller(null, null);
    expect((await GET(req())).status).toBe(401);
  });

  it("a REP's query is scoped to company AND their own agent_id (no peer sessions)", async () => {
    setCaller("rep1", REP);
    await GET(req());
    expect(eqCalls).toContainEqual({ col: "company_id", val: "co1" });
    expect(eqCalls).toContainEqual({ col: "agent_id", val: "rep1" });
  });

  it("a MANAGER's query is company-scoped but NOT agent-filtered (sees the whole team)", async () => {
    setCaller("boss", MANAGER);
    await GET(req());
    expect(eqCalls).toContainEqual({ col: "company_id", val: "co1" });
    expect(eqCalls.some((c) => c.col === "agent_id")).toBe(false);
  });

  // Founder picker 2026-10-23: the sales list shows sales calls only; meetings and huddles live under Meeting Coach.
  it.each([["rep", REP], ["manager", MANAGER]])("a %s's list leaves out meetings and huddles, in the query", async (_who, profile) => {
    setCaller("u1", profile);
    await GET(req());
    expect(notCalls).toContainEqual(["session_kind", "in", "(meeting,huddle)"]);
  });
});

/**
 * The badge + signal event reads were UNBOUNDED `.select()`s (silently capped at 1000 rows) until the
 * truncation-class fix (founder-authorized 2026-08-12); both now page via fetchAllPaged. Two things about that
 * change are load-bearing and were previously unguarded (TBC closure residual R3):
 *
 *   1. The SIGNAL read must page by (created_at desc, id desc) — the route keeps the FIRST-seen event per
 *      (session, kind), so "first seen" only equals "latest" if that descending order is preserved across
 *      pages. Regressing to `.order("id")` alone (the exact mistake the route comment warns against) would make
 *      an OLDER pivot win. Guarded two ways: (A) the captured `.order()` arguments assert the contract, and
 *      (B) a behavioural test feeds the events in the contracted desc order and asserts the latest pivot wins.
 *      The mock returns rows in the DB's contracted order, so (B) guards the route's first-seen loop while (A)
 *      guards the order contract itself — neither alone is sufficient.
 *   2. A badge-read ERROR must set badgesAvailable=false (§3.4 honest-unavailable), never a false "nothing
 *      generated" for every session.
 */
type EventRow = { kind: string; subject: string; id: string; payload?: unknown; created_at?: string };
const isSignalKinds = (kinds: unknown) =>
  Array.isArray(kinds) && kinds.includes("coach.session_pivot_generated");

function richAdmin(opts: {
  sessions: Array<Record<string, unknown>>;
  badgeEvents?: EventRow[];
  signalEvents?: EventRow[];
  attemptEvents?: EventRow[];
  badgeError?: boolean;
  signalError?: boolean;
  attemptError?: boolean;
}) {
  const signalOrderCalls: Array<[string, unknown]> = [];
  const badgeOrderCalls: Array<[string, unknown]> = [];
  /** How many subjects each events request carried (2026-12-10: at most 100). */
  const subjectSizes: number[] = [];
  const from = (table: string) => {
    if (table === "coaching_sessions") {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.not = () => chain;
      chain.order = () => chain;
      chain.limit = () => chain;
      chain.gte = () => chain;
      // Paged (2026-11-26): the first page holds the sessions, later pages are empty.
      chain.range = (rangeFrom: number) => Promise.resolve({ data: rangeFrom > 0 ? [] : opts.sessions, error: null });
      chain.then = (res: (v: unknown) => unknown) => res({ data: opts.sessions, error: null });
      return chain;
    }
    if (table === "events") {
      // A query is one of three: badge (.in("kind",[…generated])), signal (.in("kind",[…pivot])), or the
      // dissect-attempt reason read (.eq("kind","coach.dissect_attempted")). Track the kind from BOTH .in and .eq.
      let kinds: unknown = null;
      let singleKind: string | null = null;
      let subjectsAsked: string[] | null = null;
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.in = (col: string, vals: unknown) => {
        if (col === "kind") kinds = vals;
        if (col === "subject") {
          subjectsAsked = vals as string[];
          subjectSizes.push(subjectsAsked.length);
        }
        return chain;
      };
      chain.eq = (col: string, val: unknown) => {
        if (col === "kind") singleKind = String(val);
        return chain;
      };
      chain.order = (col: string, o: unknown) => {
        if (singleKind !== "coach.dissect_attempted") {
          (isSignalKinds(kinds) ? signalOrderCalls : badgeOrderCalls).push([col, o]);
        }
        return chain;
      };
      chain.range = (rangeFrom: number) => {
        if (singleKind === "coach.dissect_attempted") {
          if (opts.attemptError) return Promise.resolve({ data: null, error: { message: "boom" } });
          return Promise.resolve({ data: rangeFrom > 0 ? [] : (opts.attemptEvents ?? []), error: null });
        }
        const signal = isSignalKinds(kinds);
        if (signal && opts.signalError) return Promise.resolve({ data: null, error: { message: "boom" } });
        if (!signal && opts.badgeError) {
          return Promise.resolve({ data: null, error: { message: "boom" } });
        }
        const all = signal ? (opts.signalEvents ?? []) : (opts.badgeEvents ?? []);
        // Only the events of the subjects this request asked for, as the database would answer.
        const rows = subjectsAsked ? all.filter((r) => subjectsAsked!.includes(r.subject)) : all;
        // One short page (<1000) ends fetchAllPaged; page 1+ is empty.
        return Promise.resolve({ data: rangeFrom > 0 ? [] : rows, error: null });
      };
      return chain;
    }
    if (table === "profiles") {
      // A manager's list names each call's rep (0337 tests run as a manager).
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in"]) chain[m] = () => chain;
      chain.then = (res: (v: unknown) => unknown) => res({ data: [], error: null });
      return chain;
    }
    throw new Error(`unexpected table ${table}`);
  };
  return { from, signalOrderCalls, badgeOrderCalls, subjectSizes };
}

const session = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  agent_id: "rep1",
  client_label: "Acme",
  context: "in_person",
  status: "reviewed",
  started_at: "2026-01-01T00:00:00Z",
  ended_at: "2026-01-01T00:30:00Z",
  audio_duration_seconds: 1800,
  territory: null,
  offer: null,
  outcome: "sold",
  ...over,
});

describe("GET /list — paged badge + signal reads (truncation-class fix, R3)", () => {
  it("(A) pages the SIGNAL read by (created_at desc, id desc) and the BADGE read by id", async () => {
    setCaller("rep1", REP);
    const admin = richAdmin({ sessions: [session()] });
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(admin);
    await GET(req());
    // The exact ordering the latest-wins rule depends on — a regression to `.order("id")` alone fails here.
    expect(admin.signalOrderCalls).toEqual([
      ["created_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(admin.badgeOrderCalls).toEqual([["id", undefined]]);
  });

  it("(B) latest pivot per session wins — the newest event is kept, not an older one", async () => {
    setCaller("rep1", REP);
    // Supplied in the DB's contracted desc order: newest (gained) first, older (lost) second. First-seen wins,
    // so on a SOLD session the flag must be 'outstanding'. If the order were reversed (older winning), the lost
    // pivot would classify as 'examination', which a rep never sees → flag null. So this pins latest-wins.
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({
        sessions: [session()],
        signalEvents: [
          {
            kind: "coach.session_pivot_generated",
            subject: "sales_session:s1",
            id: "e2",
            created_at: "2026-01-02T00:00:00Z",
            payload: { pivot: { direction: "gained" } },
          },
          {
            kind: "coach.session_pivot_generated",
            subject: "sales_session:s1",
            id: "e1",
            created_at: "2026-01-01T00:00:00Z",
            payload: { pivot: { direction: "lost" } },
          },
        ],
      }),
    );
    const body = await (await GET(req())).json();
    expect(body.sessions[0].flag?.kind).toBe("outstanding");
  });

  it("(B) badge events from the paged read populate the per-session flags", async () => {
    setCaller("rep1", REP);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({
        sessions: [session()],
        badgeEvents: [
          { kind: "coach.dissect_generated", subject: "sales_session:s1", id: "b1" },
          { kind: "coach.session_summary_generated", subject: "sales_session:s1", id: "b2" },
        ],
      }),
    );
    const body = await (await GET(req())).json();
    expect(body.badgesAvailable).toBe(true);
    expect(body.sessions[0].hasDissect).toBe(true);
    expect(body.sessions[0].hasSummary).toBe(true);
    expect(body.sessions[0].hasReview).toBe(false);
  });

  it("a manager's list leaves out calls a company phrase hid from them; a failed check is degraded (0337)", async () => {
    setCaller("boss", MANAGER);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(richAdmin({ sessions: [session({ id: "s1" }), session({ id: "s2" })] }));
    hide.ids = new Set(["s1"]);
    const body = await (await GET(req())).json();
    hide.ids = new Set();
    expect(body.sessions.map((x: { id: string }) => x.id)).toEqual(["s2"]);
    hide.fail = true;
    const failed = await (await GET(req())).json();
    hide.fail = false;
    expect(failed).toEqual({ degraded: true });
  });
  it("a manager sees only reps in their reporting tree (0273; this route reads with the service role)", async () => {
    setCaller("boss", MANAGER);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({ sessions: [session({ id: "s1", agent_id: "rep1" }), session({ id: "s2", agent_id: "elsewhere" })] }),
    );
    tree.out = new Set(["elsewhere"]);
    const body = await (await GET(req())).json();
    expect(body.sessions.map((x: { id: string }) => x.id)).toEqual(["s1"]);
    expect(body.truncated).toBe(false);
  });
  it("a tree check that can't be answered is degraded, never an empty list (review 2026-11-26)", async () => {
    setCaller("boss", MANAGER);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(richAdmin({ sessions: [session({ id: "s1", agent_id: "rep1" })] }));
    tree.fail = true;
    const body = await (await GET(req())).json();
    tree.fail = false;
    expect(body).toEqual({ degraded: true });
  });
  it("a rep's own list isn't hide-checked — the rep always sees their own calls (0337)", async () => {
    setCaller("rep1", REP);
    hide.calls = 0;
    await GET(req());
    expect(hide.calls).toBe(0);
  });

  it("REGRESSION (finding 3): the 'reviewed' filter returns ended sessions WITH a review event (status='reviewed' is never written)", async () => {
    setCaller("rep1", REP);
    const reqReviewed = () =>
      ({ url: "https://x/api/coach/sales-session/list?status=reviewed" }) as unknown as Parameters<typeof GET>[0];
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({
        // Two ENDED sessions; only s1 has a review event. Old code filtered on status='reviewed' (never
        // written) → zero rows for everyone. New code fetches ended + keeps only those with a review event.
        sessions: [session({ id: "s1", status: "ended" }), session({ id: "s2", status: "ended" })],
        badgeEvents: [{ kind: "coach.sales_review_generated", subject: "sales_session:s1", id: "b1" }],
      }),
    );
    const body = await (await GET(reqReviewed())).json();
    expect(body.sessions.map((r: { id: string }) => r.id)).toEqual(["s1"]); // s1 kept, s2 dropped, NOT empty
  });

  it("a failed flag or one-sided read also says the badges are unavailable (review 2026-12-21)", async () => {
    setCaller("rep1", REP);
    for (const fail of [{ signalError: true }, { attemptError: true }]) {
      (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(richAdmin({ sessions: [session()], ...fail }));
      const body = await (await GET(req())).json();
      expect(body.badgesAvailable).toBe(false);
      expect(body.sessions).toHaveLength(1);
    }
  });
  it("(2) a badge-read error sets badgesAvailable=false (§3.4 honest-unavailable, not a false 'nothing generated')", async () => {
    setCaller("rep1", REP);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({ sessions: [session()], badgeError: true }),
    );
    const body = await (await GET(req())).json();
    expect(body.badgesAvailable).toBe(false);
    expect(body.sessions[0].hasDissect).toBe(false);
  });
});

/**
 * readIssue — the honest "why no dissect" status (9/2 partner meeting). A one-sided session (the rep's side
 * wasn't captured → 0 agent turns) carries a coach.dissect_attempted event with payload.reason "no_agent_turns"
 * and no coach.dissect_generated. The list surfaces readIssue:"one-sided" so the absent Dissect badge reads as
 * "one-sided", not "broken"/"processing". A later re-transcription that DOES produce a dissect must clear it.
 */
describe("GET /list — readIssue (why there is no read)", () => {
  it("no_agent_turns attempt + no dissect → readIssue 'one-sided'", async () => {
    setCaller("rep1", REP);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({
        sessions: [session()],
        attemptEvents: [
          {
            kind: "coach.dissect_attempted",
            subject: "sales_session:s1",
            id: "a1",
            created_at: "2026-01-02T00:00:00Z",
            payload: { reason: "no_agent_turns" },
          },
        ],
      }),
    );
    const body = await (await GET(req())).json();
    expect(body.sessions[0].readIssue).toBe("one-sided");
  });

  it("reason 'no_signal' (two-sided, LLM starved) is NOT flagged one-sided", async () => {
    setCaller("rep1", REP);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({
        sessions: [session()],
        attemptEvents: [
          { kind: "coach.dissect_attempted", subject: "sales_session:s1", id: "a1", created_at: "2026-01-02T00:00:00Z", payload: { reason: "no_signal" } },
        ],
      }),
    );
    const body = await (await GET(req())).json();
    expect(body.sessions[0].readIssue).toBeNull();
  });

  it("a dissect that later landed clears the one-sided status (hasDissect wins)", async () => {
    setCaller("rep1", REP);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({
        sessions: [session()],
        badgeEvents: [{ kind: "coach.dissect_generated", subject: "sales_session:s1", id: "b1" }],
        attemptEvents: [
          { kind: "coach.dissect_attempted", subject: "sales_session:s1", id: "a1", created_at: "2026-01-01T00:00:00Z", payload: { reason: "no_agent_turns" } },
        ],
      }),
    );
    const body = await (await GET(req())).json();
    expect(body.sessions[0].hasDissect).toBe(true);
    expect(body.sessions[0].readIssue).toBeNull();
  });
});

/**
 * readIssue "unfinished" — the coach failed, and until now that showed as nothing at all.
 *
 * Measured on production 2026-09-10: 92 of 100 stored declines say "no_signal", covering four genuinely
 * different events, and the declined calls are systematically the LONGER ones — median 683 transcript words
 * against 341 for the ones that succeeded. Thin content would be SHORT, so for most of these the rep did
 * everything right and the dashboard showed them no read, no badge and no reason, on more than half of every
 * session recorded. runAndStoreDissect now records WHICH empty it hit, so only the ones that mean the COACH
 * failed are surfaced.
 */
describe("GET /list — readIssue 'unfinished' (the coach failed, not the call)", () => {
  const attempt = (payload: Record<string, unknown>) => ({
    kind: "coach.dissect_attempted",
    subject: "sales_session:s1",
    id: "a1",
    created_at: "2026-01-02T00:00:00Z",
    payload,
  });
  const listWith = async (payload: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
    setCaller("rep1", REP);
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      richAdmin({ sessions: [session()], attemptEvents: [attempt(payload)], ...extra }),
    );
    return (await (await GET(req())).json()).sessions[0];
  };

  it("shape 'llm_empty' → 'unfinished' — the starvation shape", async () => {
    expect((await listWith({ reason: "no_signal", shape: "llm_empty" })).readIssue).toBe("unfinished");
  });

  it("shapes 'unparsable' and 'threw' → 'unfinished' as well", async () => {
    expect((await listWith({ reason: "no_signal", shape: "unparsable" })).readIssue).toBe("unfinished");
    expect((await listWith({ reason: "no_signal", shape: "threw" })).readIssue).toBe("unfinished");
  });

  it("shape 'no_strengths' stays SILENT — the coach read the call and honestly found little", async () => {
    expect((await listWith({ reason: "no_signal", shape: "no_strengths" })).readIssue).toBeNull();
  });

  it("an OLDER decline with no shape stays silent — we do not know, so we do not guess", async () => {
    expect((await listWith({ reason: "no_signal" })).readIssue).toBeNull();
  });

  it("one-sided still wins over a shape — it is the capture problem, and it is the fixable one", async () => {
    expect((await listWith({ reason: "no_agent_turns", shape: "llm_empty" })).readIssue).toBe("one-sided");
  });

  it("a dissect that later landed clears 'unfinished' too", async () => {
    const row = await listWith(
      { reason: "no_signal", shape: "llm_empty" },
      { badgeEvents: [{ kind: "coach.dissect_generated", subject: "sales_session:s1", id: "b1" }] },
    );
    expect(row.hasDissect).toBe(true);
    expect(row.readIssue).toBeNull();
  });
});

// 2026-12-10: up to 500 "sales_session:<uuid>" subjects in one .in() is ~25 KB of URL; the gateway refuses it and the
// badges, flags and one-sided labels went missing on a long list. 100 a request now.
describe("GET /list — event reads go 100 subjects a request", () => {
  it("a 250-session page asks in groups of at most 100 and still finds a badge in the last group", async () => {
    setCaller("rep1", REP);
    const sessions = Array.from({ length: 250 }, (_, i) => session({ id: `s${i}` }));
    const admin = richAdmin({
      sessions,
      badgeEvents: [{ kind: "coach.dissect_generated", subject: "sales_session:s240", id: "e1" }],
    });
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue(admin);
    const body = await (await GET(req())).json();
    expect(Math.max(...admin.subjectSizes)).toBeLessThanOrEqual(100);
    expect(body.badgesAvailable).toBe(true);
    const s240 = (body.sessions as Array<{ id: string; hasDissect: boolean }>).find((x) => x.id === "s240");
    expect(s240?.hasDissect).toBe(true);
  });
});
