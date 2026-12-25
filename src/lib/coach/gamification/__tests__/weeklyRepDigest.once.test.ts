import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/care/email/configured", () => ({ emailConfigured: () => true }));
vi.mock("@/lib/care/email/outbound", () => ({ sendTransactionalEmail: vi.fn() }));

import { runWeeklyRepDigest, weekStartUtc } from "../weeklyDigest";

/**
 * 2026-12-24. A rerun of the weekly rep digest (a manual run, a platform retry) emailed every rep a second time: nothing
 * recorded that this week's email had gone out. Each send is now claimed in once_claims (scope rep_digest, key
 * "<rep>:<UTC Monday>"). The fake below keeps its claims across runs and refuses a second insert of the same key with
 * 23505, as the primary key does.
 */

type Row = Record<string, unknown>;
type Claim = { scope: string; key: string; company_id: string };

function db(tables: Record<string, Row[]>, opts: { claims: Claim[]; insertError?: { code?: string; message: string } }) {
  const from = (table: string) => {
    if (table === "once_claims") {
      return {
        insert: async (row: Claim) => {
          if (opts.insertError) return { error: opts.insertError };
          if (opts.claims.some((c) => c.scope === row.scope && c.key === row.key)) return { error: { code: "23505", message: "duplicate key" } };
          opts.claims.push(row);
          return { error: null };
        },
        delete: () => {
          const filters: Array<[string, unknown]> = [];
          const d: Record<string, unknown> = {
            eq: (col: string, val: unknown) => (filters.push([col, val]), d),
            then: (res: (v: unknown) => unknown) => {
              const keep = opts.claims.filter((c) => !filters.every(([col, val]) => (c as Record<string, unknown>)[col] === val));
              opts.claims.splice(0, opts.claims.length, ...keep);
              return res({ error: null });
            },
          };
          return d;
        },
      };
    }
    let rows = [...(tables[table] ?? [])];
    const q: Record<string, unknown> = {
      select: () => q,
      in: (col: string, vals: unknown[]) => ((rows = rows.filter((r) => vals.includes(r[col]))), q),
      eq: (col: string, val: unknown) => ((rows = rows.filter((r) => r[col] === val)), q),
      neq: (col: string, val: unknown) => ((rows = rows.filter((r) => r[col] !== val)), q),
      gte: (col: string, val: string) => ((rows = rows.filter((r) => String(r[col]) >= val)), q),
      order: () => q,
      range: (lo: number) => ((rows = lo > 0 ? [] : rows), q),
      then: (res: (v: unknown) => unknown) => res({ data: rows, error: null }),
    };
    return q;
  };
  return { from, auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@example.test` } } }) } } } as never;
}

const NOW = Date.parse("2026-11-23T12:00:00Z"); // a Monday
const LATER_SAME_WEEK = Date.parse("2026-11-26T09:00:00Z"); // Thursday
const NEXT_WEEK = Date.parse("2026-11-30T12:00:00Z");
const THIS_WEEK = "2026-11-21T10:00:00Z";

const TABLES: Record<string, Row[]> = {
  agent_point_ledger_by_channel: [
    { agent_id: "rep-1", points: 70, session_id: "s1", channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
    { agent_id: "rep-2", points: 60, session_id: "s2", channel: "in_person", reason: "session_score", created_at: THIS_WEEK },
  ],
  coaching_sessions: [],
  profiles: [
    { id: "rep-1", full_name: "Pat Rep", status: "active", company_id: "co1" },
    { id: "rep-2", full_name: "Sam Rep", status: "active", company_id: "co1" },
  ],
};

function recorder(fail: Set<string> = new Set()) {
  const sent: string[] = [];
  const send = (async (m: { to: string }) => {
    if (fail.has(m.to)) return { ok: false };
    sent.push(m.to);
    return { ok: true };
  }) as never;
  return { sent, send };
}

describe("the reps' weekly email goes out once per rep per week, whatever reruns the job", () => {
  it("a second run the same week sends nothing and says each rep was already sent", async () => {
    const claims: Claim[] = [];
    const first = recorder();
    const r1 = await runWeeklyRepDigest({ admin: db(TABLES, { claims }), now: NOW, appBaseUrl: "https://app.test", send: first.send });
    expect(r1.repsEmailed).toBe(2);
    expect(claims.map((c) => c.key).sort()).toEqual(["rep-1:2026-11-23", "rep-2:2026-11-23"]);
    expect(claims.every((c) => c.scope === "rep_digest" && c.company_id === "co1")).toBe(true);

    const second = recorder();
    const r2 = await runWeeklyRepDigest({ admin: db(TABLES, { claims }), now: LATER_SAME_WEEK, appBaseUrl: "https://app.test", send: second.send });
    expect(second.sent).toEqual([]);
    expect(r2.repsEmailed).toBe(0);
    expect(r2.skippedAlreadySent).toBe(2);
  });

  it("next week's run sends again", async () => {
    const claims: Claim[] = [{ scope: "rep_digest", key: "rep-1:2026-11-23", company_id: "co1" }];
    const rec = recorder();
    // Its own week's activity (the digest reads the 7 days before the run).
    const nextWeek = {
      ...TABLES,
      agent_point_ledger_by_channel: TABLES.agent_point_ledger_by_channel!.map((r) => ({ ...r, created_at: "2026-11-28T10:00:00Z" })),
    };
    const r = await runWeeklyRepDigest({ admin: db(nextWeek, { claims }), now: NEXT_WEEK, appBaseUrl: "https://app.test", send: rec.send });
    expect(r.repsEmailed).toBe(2);
    expect(r.skippedAlreadySent).toBe(0);
    expect(claims.map((c) => c.key).sort()).toEqual(["rep-1:2026-11-23", "rep-1:2026-11-30", "rep-2:2026-11-30"]);
  });

  it("a send that fails gives the claim back, so a rerun tries that rep again", async () => {
    const claims: Claim[] = [];
    const first = recorder(new Set(["rep-2@example.test"]));
    const r1 = await runWeeklyRepDigest({ admin: db(TABLES, { claims }), now: NOW, appBaseUrl: "https://app.test", send: first.send });
    expect(r1.sendFailures).toBe(1);
    expect(claims.map((c) => c.key)).toEqual(["rep-1:2026-11-23"]);

    const second = recorder();
    const r2 = await runWeeklyRepDigest({ admin: db(TABLES, { claims }), now: LATER_SAME_WEEK, appBaseUrl: "https://app.test", send: second.send });
    expect(second.sent).toEqual(["rep-2@example.test"]);
    expect(r2.skippedAlreadySent).toBe(1);
  });

  it("a claim that cannot be written sends nothing and counts as a failure", async () => {
    const claims: Claim[] = [];
    const rec = recorder();
    const r = await runWeeklyRepDigest({
      admin: db(TABLES, { claims, insertError: { code: "57014", message: "statement timeout" } }),
      now: NOW,
      appBaseUrl: "https://app.test",
      send: rec.send,
    });
    expect(rec.sent).toEqual([]);
    expect(r.sendFailures).toBe(2);
    expect(r.repsEmailed).toBe(0);
  });

  it("before 0591 is applied (no table) the email still goes out, as before the claim existed", async () => {
    const rec = recorder();
    const r = await runWeeklyRepDigest({
      admin: db(TABLES, { claims: [], insertError: { code: "42P01", message: "relation does not exist" } }),
      now: NOW,
      appBaseUrl: "https://app.test",
      send: rec.send,
    });
    expect(r.repsEmailed).toBe(2);
  });
});

describe("weekStartUtc names the week by its UTC Monday", () => {
  it.each([
    ["2026-11-23T00:00:00Z", "2026-11-23"],
    ["2026-11-29T23:59:59Z", "2026-11-23"],
    ["2026-11-30T00:00:00Z", "2026-11-30"],
    ["2027-01-01T12:00:00Z", "2026-12-28"],
  ])("%s is in the week of %s", (at, monday) => {
    expect(weekStartUtc(Date.parse(at))).toBe(monday);
  });
});
