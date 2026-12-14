import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/care/email/configured", () => ({ emailConfigured: () => true }));
vi.mock("@/lib/care/email/outbound", () => ({ sendTransactionalEmail: vi.fn() }));

import { runWeeklyManagerDigest, runWeeklyRepDigest } from "../weeklyDigest";

/**
 * 2026-11-23. The reps' weekly email counted "Deals" with its outcome and week filters sitting INSIDE a code comment, so
 * every in-person session ever, of any outcome, was a deal this week. The fake below APPLIES in/eq/gte to its rows, so
 * a query that loses a filter returns the wrong rows here exactly as it would against the database.
 */

type Row = Record<string, unknown>;

function tableDb(tables: Record<string, Row[]>, failTable?: string) {
  const query = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const q: Record<string, unknown> = {
      select: () => q,
      in: (col: string, vals: unknown[]) => ((rows = rows.filter((r) => vals.includes(r[col]))), q),
      eq: (col: string, val: unknown) => ((rows = rows.filter((r) => r[col] === val)), q),
      neq: (col: string, val: unknown) => ((rows = rows.filter((r) => r[col] !== val)), q),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      gte: (col: string, val: string) => ((rows = rows.filter((r) => String(r[col]) >= val)), q),
      order: () => q,
      // Paged reads (2026-12-10): one page of everything, then empty.
      range: (from: number) => ((rows = from > 0 ? [] : rows), q),
      then: (res: (v: unknown) => unknown) => res(table === failTable ? { data: null, error: { message: "db down" } } : { data: rows, error: null }),
    };
    return q;
  };
  return {
    from: query,
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@example.test` } } }) } },
  } as never;
}

const NOW = Date.parse("2026-11-23T12:00:00Z");
const THIS_WEEK = "2026-11-21T10:00:00Z";
const LAST_MONTH = "2026-10-20T10:00:00Z";

describe("the reps' weekly email counts deals from this week's sold in-person calls only", () => {
  it("not a no-sale, not last month's sale, not a phone call", async () => {
    const sent: Array<{ to: string; textBody: string }> = [];
    const admin = tableDb({
      agent_point_ledger_by_channel: [
        { agent_id: "rep-1", points: 70, session_id: "s1", channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
      ],
      coaching_sessions: [
        { agent_id: "rep-1", context: "in_person", outcome: "sold", created_at: THIS_WEEK },
        { agent_id: "rep-1", context: "in_person", outcome: "no_sale", created_at: THIS_WEEK },
        { agent_id: "rep-1", context: "in_person", outcome: "sold", created_at: LAST_MONTH },
        { agent_id: "rep-1", context: "phone", outcome: "sold", created_at: THIS_WEEK },
      ],
      profiles: [{ id: "rep-1", full_name: "Pat Rep" }],
    });
    const result = await runWeeklyRepDigest({
      admin,
      now: NOW,
      appBaseUrl: "https://app.test",
      send: (async (m: { to: string; textBody: string }) => {
        sent.push(m);
        return { ok: true };
      }) as never,
    });
    expect(result.repsEmailed).toBe(1);
    expect(sent[0]!.textBody).toContain("Deals: 1");
  });

  it("a failed ledger read fails the run (the cron's 500), never 'nobody had activity' (2026-12-10)", async () => {
    const admin = {
      from: () => {
        const q: Record<string, unknown> = {};
        for (const m of ["select", "in", "eq", "gte", "order", "range"]) q[m] = () => q;
        q.then = (res: (v: unknown) => unknown) => res({ data: null, error: { message: "boom" } });
        return q;
      },
      auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
    } as never;
    await expect(runWeeklyRepDigest({ admin, now: NOW, send: vi.fn() as never })).rejects.toThrow();
  });

  it("a rep whose only in-person sessions are old or unsold gets no email", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const admin = tableDb({
      agent_point_ledger_by_channel: [],
      coaching_sessions: [
        { agent_id: "rep-2", context: "in_person", outcome: "no_sale", created_at: THIS_WEEK },
        { agent_id: "rep-2", context: "in_person", outcome: "sold", created_at: LAST_MONTH },
      ],
      profiles: [{ id: "rep-2", full_name: "Sam" }],
    });
    const result = await runWeeklyRepDigest({ admin, now: NOW, send: send as never });
    expect(send).not.toHaveBeenCalled();
    expect(result.repsEmailed).toBe(0);
  });

  it("a removed rep gets no digest; an active one still does (2026-12-14)", async () => {
    const sent: Array<{ to: string }> = [];
    const admin = tableDb({
      agent_point_ledger_by_channel: [
        { agent_id: "rep-1", points: 70, session_id: "s1", channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
        { agent_id: "rep-2", points: 60, session_id: "s2", channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
      ],
      coaching_sessions: [],
      profiles: [
        { id: "rep-1", full_name: "Pat Rep", status: "active" },
        { id: "rep-2", full_name: "Gone Rep", status: "removed" },
      ],
    });
    const result = await runWeeklyRepDigest({
      admin,
      now: NOW,
      appBaseUrl: "https://app.test",
      send: (async (m: { to: string }) => {
        sent.push(m);
        return { ok: true };
      }) as never,
    });
    expect(result.repsEmailed).toBe(1);
    expect(sent.map((m) => m.to)).toEqual(["rep-1@example.test"]);
  });
});

describe("the managers' weekly team digest goes to current managers only (2026-12-14)", () => {
  it("a removed admin gets no team digest; an active admin does", async () => {
    const sent: Array<{ to: string }> = [];
    const admin = tableDb({
      agent_point_ledger_by_channel: [
        { company_id: "co1", agent_id: "rep-1", points: 70, channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
      ],
      coaching_sessions: [],
      companies: [{ id: "co1", name: "Team" }],
      profiles: [
        { id: "rep-1", full_name: "Pat Rep", company_id: "co1", role: "member", sales_coach_role: "agent", status: "active" },
        { id: "mgr-1", full_name: "Active Admin", company_id: "co1", role: "admin", sales_coach_role: null, status: "active" },
        { id: "mgr-2", full_name: "Gone Admin", company_id: "co1", role: "admin", sales_coach_role: null, status: "removed" },
      ],
    });
    await runWeeklyManagerDigest({
      admin,
      now: NOW,
      appBaseUrl: "https://app.test",
      send: (async (m: { to: string }) => {
        sent.push(m);
        return { ok: true };
      }) as never,
    });
    expect(sent.map((m) => m.to)).toEqual(["mgr-1@example.test"]);
  });
});

describe("the managers' digest never emails a week built from a failed read (review 2026-12-14)", () => {
  it.each(["agent_point_ledger_by_channel", "coaching_sessions", "profiles"])("a failed %s read throws and sends nothing", async (table) => {
    const sent: unknown[] = [];
    const admin = tableDb(
      {
        agent_point_ledger_by_channel: [{ company_id: "co1", agent_id: "rep-1", points: 70, channel: "in_person", reason: "session_score", created_at: THIS_WEEK }],
        coaching_sessions: [],
        companies: [{ id: "co1", name: "Team" }],
        profiles: [{ id: "mgr-1", full_name: "Admin", company_id: "co1", role: "admin", sales_coach_role: null, status: "active" }],
      },
      table,
    );
    await expect(
      runWeeklyManagerDigest({ admin, now: NOW, appBaseUrl: "https://app.test", send: (async (m: unknown) => (sent.push(m), { ok: true })) as never }),
    ).rejects.toThrow(/failed/);
    expect(sent).toHaveLength(0);
  });
});

describe("the managers' digest reads past the API's 1000-row page (review 2026-12-15)", () => {
  it("a company whose rows sit past the first 1000 is emailed, and deals past 1000 are counted", async () => {
    // A fake that honours range(from, to) the way the API does; with no range it stops at 1000 rows.
    const tables: Record<string, Row[]> = {
      agent_point_ledger_by_channel: [
        ...Array.from({ length: 1100 }, () => ({ company_id: "co1", agent_id: "rep-1", points: 10, channel: "in_person", reason: "session_score", created_at: THIS_WEEK })),
        { company_id: "co2", agent_id: "rep-2", points: 50, channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
      ],
      coaching_sessions: Array.from({ length: 1005 }, () => ({ company_id: "co1", agent_id: "rep-1", context: "in_person", outcome: "sold", created_at: THIS_WEEK })),
      companies: [{ id: "co1", name: "One" }, { id: "co2", name: "Two" }],
      profiles: [
        { id: "mgr-1", full_name: "Admin One", company_id: "co1", role: "admin", sales_coach_role: null, status: "active" },
        { id: "mgr-2", full_name: "Admin Two", company_id: "co2", role: "admin", sales_coach_role: null, status: "active" },
        { id: "rep-1", full_name: "Rep One", company_id: "co1", role: "member", sales_coach_role: null, status: "active" },
        { id: "rep-2", full_name: "Rep Two", company_id: "co2", role: "member", sales_coach_role: null, status: "active" },
      ],
    };
    const admin = {
      from: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        let lo = 0;
        let hi = 999;
        const q: Record<string, unknown> = {
          select: () => q,
          in: (col: string, vals: unknown[]) => ((rows = rows.filter((r) => vals.includes(r[col]))), q),
          eq: (col: string, val: unknown) => ((rows = rows.filter((r) => r[col] === val)), q),
          neq: (col: string, val: unknown) => ((rows = rows.filter((r) => r[col] !== val)), q),
          gte: (col: string, val: string) => ((rows = rows.filter((r) => String(r[col]) >= val)), q),
          order: () => q,
          range: (a: number, b: number) => ((lo = a), (hi = b), q),
          maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
          then: (res: (v: unknown) => unknown) => res({ data: rows.slice(lo, hi + 1), error: null }),
        };
        return q;
      },
      auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@example.test` } } }) } },
    } as never;
    const sent: Array<{ to: string; textBody: string }> = [];
    await runWeeklyManagerDigest({
      admin,
      now: NOW,
      appBaseUrl: "https://app.test",
      send: (async (m: { to: string; textBody: string }) => (sent.push(m), { ok: true })) as never,
    });
    expect(sent.map((m) => m.to).sort()).toEqual(["mgr-1@example.test", "mgr-2@example.test"]);
    expect(sent.find((m) => m.to === "mgr-1@example.test")!.textBody).toContain("Deals: 1005");
  });
});

