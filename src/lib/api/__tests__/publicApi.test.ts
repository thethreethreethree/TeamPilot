import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The public read API (0378; Gong M31). Pinned: only a live key with the scope works; revoked or unknown is 401; the
 * daily limit is 429; every list statement pins the key's company; calls with an active hide are left out.
 */
const st = vi.hoisted(() => ({
  key: null as Record<string, unknown> | null,
  dayCount: 0,
  eqs: [] as Array<[string, string, unknown]>,
  sessions: [] as unknown[],
  hidden: new Set<string>(),
  usage: [] as unknown[],
  maker: { role: "CEO", status: "active" } as Record<string, unknown> | null,
  audit: [] as unknown[],
  lt: null as unknown,
  gte: [] as Array<[string, string, unknown]>,
  stats: [] as unknown[],
  people: [] as unknown[],
  pitches: [] as unknown[],
  items: [] as unknown[],
  selects: [] as Array<[string, string]>,
  t: {} as Record<string, unknown[]>,
  invisible: new Set<string>(),
  or: null as unknown,
  viewer: null as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenInCompanyFrom: vi.fn(async () => st.hidden) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: { p_viewer: string; p_ids: string[] }) =>
      fn === "rss_visible_pitch_ids" ? ((st.viewer = args.p_viewer), { data: args.p_ids.filter((id) => !st.invisible.has(id)), error: null }) : { data: null, error: null },
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ["order", "in", "neq"]) q[m] = () => q;
      q.or = (f: string) => ((st.or = f), q);
      q.gte = (col: string, v: unknown) => (st.gte.push([table, col, v]), q);
      q.select = (cols: string) => (st.selects.push([table, cols]), q);
      q.eq = (col: string, v: unknown) => (st.eqs.push([table, col, v]), q);
      q.maybeSingle = async () => ({ data: table === "api_keys" ? st.key : table === "profiles" ? st.maker : table in st.t ? (st.t[table]?.[0] ?? null) : null, error: null });
      q.range = async (f?: number) => (table in st.t ? { data: (f ?? 0) > 0 ? [] : st.t[table], error: null } : { data: table === "coaching_sessions" ? st.sessions : table === "audit_log" ? st.audit : table === "session_interaction_stats" ? st.stats : table === "profiles" ? st.people : table === "pitch_scores" ? st.pitches : table === "pitch_score_elements" ? st.items : [], error: null });
      q.is = () => q;
      q.lt = (_c: string, v: unknown) => ((st.lt = v), q);
      q.limit = async () => (table in st.t ? { data: st.t[table], error: null } : { data: table === "audit_log" ? st.audit : table === "profiles" ? st.people : [], error: null });
      q.then = (r: (v: unknown) => unknown) => r(table in st.t ? { data: st.t[table], error: null } : { data: null, error: null, count: st.dayCount });
      q.insert = async (row: unknown) => (st.usage.push(row), { error: null });
      return q;
    },
  }),
}));
import { API_MAX_PAGE, hashApiKey, newApiKey, paging, underPerSecond } from "../publicApi";
import { readCall, readResource } from "../publicApiRead";

const KEY = `els_${"a".repeat(43)}`;
const req = (path: string, key = KEY) => new Request(`http://x${path}`, { headers: { authorization: `Bearer ${key}` } });
beforeEach(() => {
  st.key = { id: "k1", company_id: "co1", created_by: "admin-1", scopes: ["read"], revoked_at: null };
  st.dayCount = 0;
  st.maker = { role: "CEO", status: "active" };
  st.audit = [];
  st.lt = null;
  st.gte = [];
  st.eqs = [];
  st.sessions = [];
  st.hidden = new Set();
  st.usage = [];
  st.stats = [];
  st.people = [];
  st.pitches = [];
  st.items = [];
  st.selects = [];
  st.t = {};
  st.invisible = new Set();
  st.or = null;
  st.viewer = null;
});

describe("public API keys", () => {
  it("a key is random and only its hash identifies it", () => {
    const a = newApiKey();
    const b = newApiKey();
    expect(a.key).not.toBe(b.key);
    expect(a.hash).toBe(hashApiKey(a.key));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.prefix).toBe(a.key.slice(0, 10));
  });
  it("no key, an unknown key, a revoked key → 401; a key without the scope → 403", async () => {
    expect((await readResource(new Request("http://x/api/v1/deals"), "deals")).status).toBe(401);
    st.key = null;
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(401);
    st.key = { id: "k1", company_id: "co1", created_by: "a", scopes: ["read"], revoked_at: "2026-11-01" };
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(401);
    st.key = { id: "k2", company_id: "co1", created_by: "a", scopes: ["mcp"], revoked_at: null };
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(403);
  });
  it("a removed maker's key stops working; a role change alone keeps it (review 2026-12-14)", async () => {
    st.key = { id: "k3", company_id: "co1", created_by: "a", scopes: ["read"], revoked_at: null };
    st.maker = { role: "CEO", status: "removed" };
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(401);
    st.maker = null;
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(401);
    st.maker = { role: "Member", status: "active" };
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(200);
    expect(st.eqs.some(([t, col, v]) => t === "profiles" && col === "id" && v === "a")).toBe(true);
    expect(st.eqs.some(([t, col, v]) => t === "profiles" && col === "company_id" && v === "co1")).toBe(true);
  });
  it("?page is capped, so an absurd page never reaches the database as an offset", () => {
    expect(paging(new URL("http://x/?page=1e20&limit=100"))).toMatchObject({ page: API_MAX_PAGE, from: API_MAX_PAGE * 100 });
    expect(paging(new URL("http://x/?page=-3"))).toMatchObject({ page: 0, from: 0, to: 49 });
  });
  it("over the daily limit → 429", async () => {
    st.dayCount = 10_000;
    expect((await readResource(req("/api/v1/deals"), "deals")).status).toBe(429);
  });
  it("every list pins the key's company, and the request is recorded", async () => {
    for (const r of ["deals", "accounts", "contacts", "calls"] as const) {
      st.eqs = [];
      st.key = { id: `k-${r}`, company_id: "co1", created_by: "admin-1", scopes: ["read"], revoked_at: null }; // its own per-second window
      expect((await readResource(req(`/api/v1/${r}`), r)).status).toBe(200);
      expect(st.eqs.some(([t, col, v]) => t !== "api_keys" && t !== "api_usage" && col === "company_id" && v === "co1")).toBe(true);
    }
    expect(st.usage.length).toBeGreaterThanOrEqual(4);
  });
  it("calls with an active hide are left out", async () => {
    st.key = { id: "k-hidden", company_id: "co1", created_by: "admin-1", scopes: ["read"], revoked_at: null };
    st.sessions = [{ id: "s1" }, { id: "s2" }];
    st.hidden = new Set(["s2"]);
    const j = await (await readResource(req("/api/v1/calls"), "calls")).json();
    expect(j.data.map((x: { id: string }) => x.id)).toEqual(["s1"]);
    // the page read 2 rows of a limit of 50: no more pages (review 2026-11-28: `more`, not a short page, says so)
    expect(j.more).toBe(false);
  });
  it("per second: three pass, the fourth waits", () => {
    const t = 1_000_000;
    expect([0, 1, 2, 3].map((i) => underPerSecond("kx", t + i))).toEqual([true, true, true, false]);
    expect(underPerSecond("kx", t + 1500)).toBe(true);
  });
  it("the audit log (F31.5): pinned to the key's company, and only while the key's maker is still an admin", async () => {
    st.key = { ...st.key!, id: "k-audit-1" };
    expect((await readResource(req("/api/v1/audit"), "audit")).status).toBe(200);
    expect(st.eqs).toContainEqual(["audit_log", "company_id", "co1"]);
    expect(st.eqs).toContainEqual(["profiles", "id", "admin-1"]);
    st.maker = { role: "Member", status: "active" };
    st.key = { ...st.key!, id: "k-audit-2" }; // a fresh key each time: the per-second limit is per key
    expect((await readResource(req("/api/v1/audit"), "audit")).status).toBe(403);
    st.maker = { role: "CEO", status: "removed" };
    st.key = { ...st.key!, id: "k-audit-3" };
    expect((await readResource(req("/api/v1/audit"), "audit")).status).toBe(401); // a removed maker's key is refused outright
  });
  it("the audit log keeps the API's own rule: hidden calls' rows are left out, free text and secrets are removed", async () => {
    st.key = { ...st.key!, id: "k-audit-4" };
    st.hidden = new Set(["hidden-call"]);
    st.audit = [
      { id: 9, actor_id: "a", action: "call.hide_phrase_add", object_type: "company", object_id: "co1", meta: { phrase: "card number", count: 2 }, created_at: "t" },
      { id: 8, actor_id: "a", action: "webhook.add", object_type: "webhook_endpoint", object_id: "w1", meta: { url: "https://x/hook?token=s3cret", events: ["deal.closed"] }, created_at: "t" },
      { id: 7, actor_id: "a", action: "recording.trim", object_type: "coaching_session", object_id: "hidden-call", meta: {}, created_at: "t" },
    ];
    const j = await (await readResource(req("/api/v1/audit"), "audit")).json();
    expect(j.data.map((r: { id: number }) => r.id)).toEqual([9, 8]);
    expect(j.data[0].meta).toEqual({ count: 2 });
    expect(JSON.stringify(j)).not.toContain("s3cret");
    expect(JSON.stringify(j)).not.toContain("card number");
    st.hidden = new Set();
  });
  it("a score override on a hidden call is left out of the audit log too: its pitch is mapped to its call (review 2026-12-14)", async () => {
    st.key = { ...st.key!, id: "k-audit-6" };
    st.hidden = new Set(["hidden-call"]);
    st.t = { pitch_scores: [{ id: "p-hidden", session_id: "hidden-call" }, { id: "p-open", session_id: "open-call" }] };
    st.audit = [
      { id: 12, actor_id: "a", action: "score.override", object_type: "pitch_score", object_id: "p-hidden", meta: { itemId: "x", newValue: 1, total: 7 }, created_at: "t" },
      { id: 11, actor_id: "a", action: "score.override", object_type: "pitch_score", object_id: "p-open", meta: { itemId: "y", newValue: 2, total: 8 }, created_at: "t" },
    ];
    const j = await (await readResource(req("/api/v1/audit"), "audit")).json();
    expect(j.data.map((r: { id: number }) => r.id)).toEqual([11]);
    expect(st.eqs).toContainEqual(["pitch_scores", "company_id", "co1"]);
    st.hidden = new Set();
  });
  it("a fractional ?limit is a whole number, never sent to the database as 2.5 (review 2026-12-14)", () => {
    expect(paging(new URL("http://x/?limit=2.5"))).toMatchObject({ limit: 2, from: 0, to: 1 });
    expect(paging(new URL("http://x/?limit=0.4"))).toMatchObject({ limit: 50 });
  });
  it("the audit log pages by ?before=<id>, so a growing log never repeats rows", async () => {
    st.key = { ...st.key!, id: "k-audit-5" };
    await readResource(req("/api/v1/audit?before=100&limit=10"), "audit");
    expect(st.lt).toBe(100);
  });
  it("people (E7): pinned to the key's company, and no way to reach them in the answer", async () => {
    st.key = { ...st.key!, id: "k-users-1" };
    st.people = [{ id: "u1", full_name: "Ana", role: "Member", sales_coach_role: "rep", status: "active", manager_id: "m1", created_at: "t" }];
    const r = await readResource(req("/api/v1/users"), "users");
    expect(r.status).toBe(200);
    expect(st.eqs).toContainEqual(["profiles", "company_id", "co1"]);
    const j = await r.json();
    expect(j.data).toEqual([{ id: "u1", name: "Ana", role: "Member", salesCoachRole: "rep", status: "active", managerId: "m1", createdAt: "t" }]);
    expect(JSON.stringify(j)).not.toMatch(/email|phone/i);
  });
  it("stats (E7): 7/30/90 days only; pinned; a call with an active hide is left out; latest transcript version counts", async () => {
    st.key = { ...st.key!, id: "k-stats-1" };
    expect((await readResource(req("/api/v1/stats?days=14"), "stats")).status).toBe(400);
    st.key = { ...st.key!, id: "k-stats-2" };
    const row = (session_id: string, rep_id: string, v: number, talk: number) => ({ id: 1, session_id, rep_id, transcript_version: v, talk_ratio_time: talk, longest_rep_monologue_ms: null, longest_customer_story_ms: null, interactivity: null, patience_ms: null, rep_questions_per_hour: null });
    st.stats = [row("s1", "r1", 1, 0.9), row("s1", "r1", 2, 0.5), row("s2", "r1", 1, 0.7), row("hid", "r1", 1, 0.1)];
    st.hidden = new Set(["hid"]);
    st.people = [{ id: "r1", full_name: "Ana" }];
    const r = await readResource(req("/api/v1/stats?days=7"), "stats");
    expect(r.status).toBe(200);
    expect(st.eqs).toContainEqual(["session_interaction_stats", "company_id", "co1"]);
    const j = await r.json();
    expect(j.days).toBe(7);
    expect(j.reps).toEqual([expect.objectContaining({ repId: "r1", name: "Ana", calls: 2 })]);
    expect(j.reps[0].talkRatioTime).toBeCloseTo(0.6);
    expect(j.team.calls).toBe(2);
    st.hidden = new Set();
  });
  it("scores (E13): pinned; the verdict and each item's grade, never the transcript, audio, evidence or reason; hidden calls left out", async () => {
    st.key = { ...st.key!, id: "k-scores-1" };
    st.pitches = [
      { id: "p1", session_id: "s1", rep_id: "r1", recorded_at: "t", outcome: "won", base: 60, bonus: 5, violations: 0, total: 65, band: "good", qualifying: true, rubric_version: "v1", section_points: [{ id: "intro", points: 10 }], created_at: "t" },
      { id: "p2", session_id: "hid", rep_id: "r1", recorded_at: "t", outcome: null, base: 1, bonus: 0, violations: 0, total: 1, band: "low", qualifying: false, rubric_version: "v1", section_points: null, created_at: "t" },
      { id: "p3", session_id: null, rep_id: "r2", recorded_at: "t", outcome: null, base: 50, bonus: 0, violations: 0, total: 50, band: "ok", qualifying: true, rubric_version: "v1", section_points: null, created_at: "t" },
    ];
    st.items = [{ id: "e1", pitch_id: "p1", element_id: "made-up-item", grade: "hit", points: 4 }];
    st.hidden = new Set(["hid"]);
    const r = await readResource(req("/api/v1/scores"), "scores");
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.data.map((x: { id: string }) => x.id)).toEqual(["p1", "p3"]); // a door pitch (no call) isn't hideable
    expect(j.data[0]).toMatchObject({ callId: "s1", total: 65, counts: true, items: [{ id: "made-up-item", label: "made-up-item", grade: "hit", points: 4 }] });
    expect(st.eqs).toContainEqual(["pitch_scores", "company_id", "co1"]);
    expect(st.eqs).toContainEqual(["pitch_score_elements", "company_id", "co1"]);
    const asked = st.selects.filter(([t]) => t === "pitch_scores" || t === "pitch_score_elements").map(([, c]) => c).join(",");
    expect(asked).not.toMatch(/transcript|audio_url|evidence|not_qualifying_reason/);
    st.hidden = new Set();
  });
  it("scores keep each scorecard's visibility setting: only what the key's maker may see leaves (review 2026-12-14)", async () => {
    st.key = { ...st.key!, id: "k-scores-vis" };
    st.pitches = [
      { id: "p-ok", session_id: "s1", rep_id: "r1", recorded_at: "t", outcome: "sale", total: 10, rubric_version: null, created_at: "t" },
      { id: "p-admins-only", session_id: "s2", rep_id: "r1", recorded_at: "t", outcome: "sale", total: 9, rubric_version: null, created_at: "t" },
    ];
    st.invisible = new Set(["p-admins-only"]);
    const j = await (await readResource(req("/api/v1/scores"), "scores")).json();
    expect(j.data.map((p: { id: string }) => p.id)).toEqual(["p-ok"]);
    expect(st.viewer).toBe("admin-1");
  });
  it("people page by cursor: `next` points past the last row, and ?cursor reads strictly older ones (review 2026-12-14)", async () => {
    st.key = { ...st.key!, id: "k-cursor-1" };
    st.people = [
      { id: "u2", full_name: "B", role: "member", created_at: "2026-12-02T00:00:00+00:00" },
      { id: "u1", full_name: "A", role: "member", created_at: "2026-12-01T00:00:00+00:00" },
    ];
    const j = await (await readResource(req("/api/v1/users?limit=2"), "users")).json();
    expect(j.next).toBeTruthy();
    st.key = { ...st.key!, id: "k-cursor-2" };
    expect((await readResource(req(`/api/v1/users?limit=2&cursor=${j.next}`), "users")).status).toBe(200);
    expect(st.or).toBe(`created_at.lt."2026-12-01T00:00:00+00:00",and(created_at.eq."2026-12-01T00:00:00+00:00",id.lt.u1)`);
  });
  it("a cursor the API didn't give out is a 400, never put into the query", async () => {
    st.key = { ...st.key!, id: "k-cursor-3" };
    const evil = Buffer.from(JSON.stringify(["2026-12-01", "x),id.gt.(0"])).toString("base64url");
    expect((await readResource(req(`/api/v1/users?cursor=${evil}`), "users")).status).toBe(400);
    expect((await readResource(req("/api/v1/users?cursor=not-base64-json"), "users")).status).toBe(400);
    expect(st.or).toBeNull();
  });
  it("a list that pages by ?page= refuses a cursor instead of ignoring it (review 2026-12-14)", async () => {
    st.key = { ...st.key!, id: "k-cursor-4" };
    const good = Buffer.from(JSON.stringify(["2026-12-01T00:00:00.000Z", "00000000-0000-0000-0000-000000000001"])).toString("base64url");
    const res = await readResource(req(`/api/v1/scores?cursor=${good}`), "scores");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/\?page=/);
  });
  it("trusted addresses (E15): a key with a list works only from it; refused requests are recorded", async () => {
    st.key = { id: "k-ip-1", company_id: "co1", created_by: "admin-1", scopes: ["read"], revoked_at: null, allowed_ips: ["203.0.113.0/24"] };
    const at = (ip?: string) => new Request("http://x/api/v1/deals", { headers: { authorization: `Bearer ${KEY}`, ...(ip ? { "x-real-ip": ip } : {}) } });
    expect((await readResource(at("198.51.100.1"), "deals")).status).toBe(403);
    expect((await readResource(at(), "deals")).status).toBe(403);
    expect(st.usage).toContainEqual(expect.objectContaining({ key_id: "k-ip-1", status: 403 }));
    st.key = { ...st.key!, id: "k-ip-2" };
    expect((await readResource(at("203.0.113.9"), "deals")).status).toBe(200);
    // before the scope (review 2026-11-28): from elsewhere, an MCP-only key answers the same "this address" refusal
    st.key = { id: "k-ip-3", company_id: "co1", created_by: "admin-1", scopes: ["mcp"], revoked_at: null, allowed_ips: ["203.0.113.0/24"] };
    const r = await readResource(at("198.51.100.1"), "deals");
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/this address/);
  });
  it("to-dos (E16): the deals' to-dos, deleted ones left out, pinned", async () => {
    st.key = { ...st.key!, id: "k-todos" };
    st.t = { remote_prospect_tasks: [{ id: 2, prospect_id: "d1", task_id: "t1", created_at: "t" }, { id: 1, prospect_id: "d1", task_id: "gone", created_at: "t" }], tasks: [{ id: "t1", title: "Send the proposal", status: "To Do", due_date: "2026-12-01", assignee_user_id: "r1", created_at: "t" }] };
    const j = await (await readResource(req("/api/v1/todos"), "todos")).json();
    expect(j.data).toEqual([{ id: "t1", dealId: "d1", title: "Send the proposal", status: "To Do", due: "2026-12-01", assigneeId: "r1", createdAt: "t" }]);
    expect(st.eqs).toContainEqual(["remote_prospect_tasks", "company_id", "co1"]);
    expect(st.eqs).toContainEqual(["tasks", "company_id", "co1"]);
  });
  it("library (E16): company folders only, archived and removed and hidden left out, no note", async () => {
    st.key = { ...st.key!, id: "k-lib" };
    st.hidden = new Set(["hid"]);
    st.t = {
      library_folders_current: [{ id: "f1", name: "Best openers", current_parent_id: null, created_at: "t" }, { id: "f2", name: "Old", current_parent_id: null, created_at: "t" }, { id: "f3", name: "Inside old", current_parent_id: "f2", created_at: "t" }],
      library_folder_events: [{ id: 1, folder_id: "f2", kind: "archive" }, { id: 2, folder_id: "f1", kind: "archive" }, { id: 3, folder_id: "f1", kind: "restore" }],
      library_item_removals: [{ id: 1, item_id: "i2" }],
      library_items: [{ id: "i1", folder_id: "f1", session_id: "s1", rep_id: "r1", created_at: "t" }, { id: "i2", folder_id: "f1", session_id: "s2", rep_id: "r1", created_at: "t" }, { id: "i3", folder_id: "f1", session_id: "hid", rep_id: "r1", created_at: "t" }],
    };
    const j = await (await readResource(req("/api/v1/library"), "library")).json();
    // f3 sits inside the archived f2: hidden with it, as in the app (review 2026-11-28)
    expect(j.data).toEqual([{ id: "f1", name: "Best openers", parentId: null, createdAt: "t", items: [{ id: "i1", callId: "s1", snippetId: null, repId: "r1", addedAt: "t" }] }]);
    expect(st.eqs).toContainEqual(["library_folders_current", "is_company", true]);
    expect(st.selects.filter(([t]) => t === "library_items").map(([, c]) => c).join()).not.toMatch(/note/);
    st.hidden = new Set();
  });
  it("library: a company with more live folders than one request can name is read in slices, not a 500 (review 2026-12-14)", async () => {
    st.key = { ...st.key!, id: "k-lib-many" };
    const folders = Array.from({ length: 450 }, (_, k) => ({ id: `f${String(k).padStart(3, "0")}`, name: `F${k}`, current_parent_id: null, created_at: "t" }));
    st.t = { library_folders_current: folders, library_folder_events: [], library_item_removals: [], library_items: [] };
    const res = await readResource(req("/api/v1/library"), "library");
    expect(res.status).toBe(200);
    expect((await res.json()).data).toHaveLength(450);
    expect(st.selects.filter(([t]) => t === "library_items").length).toBe(5);
  });
  it("flows (E16): company flows and enrolments, pinned", async () => {
    st.key = { ...st.key!, id: "k-flows" };
    // one step, completed → finished (the app's replayEnrolment)
    st.t = { engage_flows: [{ id: "fl1", name: "New lead", steps: [{ kind: "call", delay: { amount: 0, unit: "hours" }, title: "Call" }], owner_id: "m1", created_at: "t" }], engage_enrolments: [{ id: "e1", flow_id: "fl1", prospect_id: "d1", contact_id: "c1", rep_id: "r1", created_at: "2026-11-20T00:00:00Z" }], engage_activities: [{ id: 1, enrolment_id: "e1", step_index: 0, action: "complete_step", created_at: "2026-11-21T00:00:00Z" }] };
    const j = await (await readResource(req("/api/v1/flows"), "flows")).json();
    expect(j.flows).toEqual([expect.objectContaining({ id: "fl1", name: "New lead", ownerId: "m1" })]);
    expect(j.enrolments).toEqual([expect.objectContaining({ id: "e1", flowId: "fl1", dealId: "d1", contactId: "c1", repId: "r1", createdAt: "2026-11-20T00:00:00Z", state: "finished", step: 1 })]);
    expect(st.eqs).toContainEqual(["engage_activities", "company_id", "co1"]);
    expect(st.eqs).toContainEqual(["engage_flows", "is_company", true]);
    expect(st.eqs).toContainEqual(["engage_enrolments", "company_id", "co1"]);
  });
});

describe("calls API filters and one call (F31.1)", () => {
  const ID = "11111111-2222-4333-8444-555555555555";
  let n = 0;
  // A fresh key id per request: the per-second limit is per key (as the audit tests above do).
  const rq = (path: string) => ((st.key = st.key ? { ...st.key, id: `k-f311-${n++}` } : st.key), req(path));
  it("allowed: since / until / repId narrow the list, still pinned to the key's company", async () => {
    const r = await readResource(rq(`/api/v1/calls?since=2026-12-01&until=2026-12-05T00:00:00Z&repId=${ID}`), "calls");
    expect(r.status).toBe(200);
    expect(st.gte).toContainEqual(["coaching_sessions", "started_at", "2026-12-01T00:00:00.000Z"]);
    expect(st.lt).toBe("2026-12-05T00:00:00.000Z");
    expect(st.eqs).toContainEqual(["coaching_sessions", "agent_id", ID]);
    expect(st.eqs).toContainEqual(["coaching_sessions", "company_id", "co1"]);
  });
  it("refused: a bad date, since not before until, or a repId that isn't an id → 400, recorded, nothing read", async () => {
    for (const q of ["since=yesterday", "until=2026-13-45", "since=2026-12-05&until=2026-12-01", "repId=bob"]) {
      st.selects = [];
      const r = await readResource(rq(`/api/v1/calls?${q}`), "calls");
      expect(r.status, q).toBe(400);
      expect(st.selects.filter(([t]) => t === "coaching_sessions"), q).toEqual([]);
    }
    expect(st.usage.length).toBe(4);
  });
  it("no filters → no date or rep narrowing (the list is unchanged)", async () => {
    await readResource(rq("/api/v1/calls"), "calls");
    expect(st.gte.filter(([t]) => t === "coaching_sessions")).toEqual([]);
    expect(st.lt).toBeNull();
    expect(st.eqs.filter(([, c]) => c === "agent_id")).toEqual([]);
  });
  it("allowed: one call gives its fields, deal and latest stats — pinned on every read, no transcript", async () => {
    st.t = {
      coaching_sessions: [{ id: ID, agent_id: "r1", context: "phone", session_kind: "sales", started_at: "2026-12-01T10:00:00Z", ended_at: "2026-12-01T10:20:00Z", outcome: "won", audio_duration_seconds: 1200 }],
      remote_prospect_calls: [{ prospect_id: "d1" }],
      session_interaction_stats: [{ transcript_version: 2, talk_ratio_time: 0.55, longest_rep_monologue_ms: 90000, longest_customer_story_ms: 40000, interactivity: 7, patience_ms: 800, rep_questions_per_hour: 12 }],
    };
    const r = await readCall(rq(`/api/v1/calls/${ID}`), ID);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.data).toMatchObject({ id: ID, repId: "r1", dealId: "d1", audioSeconds: 1200, stats: { transcriptVersion: 2, repTalkShare: 0.55 } });
    for (const t of ["coaching_sessions", "remote_prospect_calls", "session_interaction_stats"]) expect(st.eqs, t).toContainEqual([t, "company_id", "co1"]);
    expect(Object.keys(j.data).sort()).toEqual(["audioSeconds", "channel", "dealId", "endedAt", "id", "kind", "outcome", "repId", "startedAt", "stats"]);
    expect(st.selects.map(([, c]) => c).join(" ")).not.toMatch(/\btext\b|lines|summary|audio_path/);
  });
  it("refused: a hidden call, an unknown or other-company call, and a non-id all answer the same 404", async () => {
    st.hidden = new Set([ID]);
    st.t = { coaching_sessions: [{ id: ID, agent_id: "r1", context: "phone" }] };
    const hidden = await readCall(rq(`/api/v1/calls/${ID}`), ID);
    expect(hidden.status).toBe(404);
    expect(st.selects.filter(([t]) => t === "coaching_sessions")).toEqual([]);
    st.hidden = new Set();
    st.t = { coaching_sessions: [] };
    const missing = await readCall(rq(`/api/v1/calls/${ID}`), ID);
    const bad = await readCall(rq("/api/v1/calls/nope"), "nope");
    expect([missing.status, bad.status]).toEqual([404, 404]);
    expect(await missing.json()).toEqual(await hidden.json());
  });
  it("refused: no key → 401, a key without read → 403, before anything is read", async () => {
    expect((await readCall(new Request(`http://x/api/v1/calls/${ID}`), ID)).status).toBe(401);
    st.key = { id: "k1", company_id: "co1", created_by: "a", scopes: ["upload"], revoked_at: null };
    expect((await readCall(rq(`/api/v1/calls/${ID}`), ID)).status).toBe(403);
    expect(st.selects.filter(([t]) => t === "coaching_sessions")).toEqual([]);
  });
  it("a call not yet transcribed has stats null, said in the note", async () => {
    st.t = { coaching_sessions: [{ id: ID, agent_id: "r1", context: "video" }], remote_prospect_calls: [], session_interaction_stats: [] };
    const j = await (await readCall(rq(`/api/v1/calls/${ID}`), ID)).json();
    expect(j.data.stats).toBeNull();
    expect(j.data.dealId).toBeNull();
    expect(j.note).toMatch(/stats is null until/);
  });
});
