import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 71 (commit 769032bd0). The commit says "a call.brief_ready always carries the brief of its own
 * transcript version, so one delivery id never goes out with two different contents (a CRM de-duplicates on the id)".
 * Only the BRIEF is pinned to the version: buildCrmCall still reads the NEWEST summary event (which carries no version)
 * and the newest 20 follow-up drafts at send time.
 *
 * Scenario: delivery 31 (v1) attempt 1 reaches the CRM, which stores it and answers 500 (recorded failed). Before the
 * retry (1 minute later) the rep writes a follow-up email (remote_followup_drafts) and the summary is rewritten for the
 * same transcript version. No newer brief exists, so attempt 2 goes out under id "31" with different followUps/summary.
 * A receiver that de-duplicates on id drops it: the CRM never gets the follow-up.
 * Now: each try keeps a fingerprint of what it sent (0617), and a retry whose content changed is queued as a new delivery.
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  due: [] as unknown[],
  inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));

vi.mock("@/lib/supabase/admin", () => {
  function builder(table: string) {
    const filters: Array<[string, unknown]> = [];
    const above: Array<[string, number]> = [];
    let order: { col: string; asc: boolean } | null = null;
    let lim = Infinity;
    const rows = () => {
      const val = (x: Record<string, unknown>, c: string) => (c.startsWith("payload->>") ? String((x.payload as Record<string, unknown> | null)?.[c.slice(10)] ?? "") : x[c]);
      let r = (store.tables[table] ?? []).filter((x) => filters.every(([c, v]) => val(x, c) === v) && above.every(([c, v]) => Number(val(x, c)) > v));
      if (order) {
        const { col, asc } = order;
        r = [...r].sort((a, b) => (Number(a[col]) - Number(b[col])) * (asc ? 1 : -1));
      }
      return r.slice(0, lim);
    };
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => { filters.push([c, v]); return b; },
      gt: (c: string, v: number) => { above.push([c, v]); return b; },
      order: (c: string, o?: { ascending?: boolean }) => { order = { col: c, asc: o?.ascending !== false }; return b; },
      limit: (n: number) => { lim = n; return b; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => res({ data: rows(), error: null }),
      insert: async (row: Row) => {
        store.inserts.push({ table, row });
        (store.tables[table] ??= []).push(row);
        return { error: null };
      },
    };
    return b;
  }
  return {
    createAdminClient: () => ({
      rpc: async (fn: string) => (fn === "rss_call_hidden_for" ? { data: false, error: null } : { data: store.due, error: null }),
      from: (t: string) => builder(t),
    }),
  };
});
vi.mock("@/lib/coach/remote/webhooks", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/webhooks")>()),
  sendSigned: vi.fn(async () => ({ ok: true, status: 200, error: null })),
}));
vi.mock("server-only", () => ({}));

import { GET } from "../route";
import { sendSigned } from "@/lib/coach/remote/webhooks";

const req = { headers: { get: (k: string) => (k.toLowerCase() === "authorization" ? "Bearer c" : null) } } as never;


beforeEach(() => {
  process.env.CRON_SECRET = "c";
  process.env.RSS_WEBHOOK_SIGNING_SECRET = "m";
  store.inserts = [];
  store.tables = {
    coaching_sessions: [{ id: "s7", company_id: "co1", agent_id: "r1", started_at: "2027-01-02T09:00:00Z", context: "phone", client_label: null, outcome: null }],
    profiles: [{ id: "r1", company_id: "co1", full_name: "Rep" }],
    remote_call_briefs: [{ session_id: "s7", company_id: "co1", transcript_version: 1, key_points: ["v1 point"], next_steps: [] }],
    events: [{ company_id: "co1", kind: "coach.session_summary_generated", subject: "sales_session:s7", payload: { summary: "First summary." } }],
    remote_followup_drafts: [],
    webhook_deliveries: [{ id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } }],
  };
  store.due = [{ delivery_id: 31, company_id: "co1", endpoint_id: "ep", url: "https://crm.example.com", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 }, created_at: "2027-01-02T10:00:00Z", attempts: 0 }];
  vi.mocked(sendSigned).mockReset();
});

describe("cross-exam round 71: a retried delivery id carries the same content", () => {
  it("a retry whose call changed is not sent under the old id; it is queued as a new delivery", async () => {
    vi.mocked(sendSigned).mockResolvedValueOnce({ ok: false, status: 500, error: "HTTP 500" });
    await GET(req);
    // Between the tries: the rep writes a follow-up and the summary is rewritten (same transcript version, no new brief).
    store.tables.remote_followup_drafts = [{ company_id: "co1", session_id: "s7", channel: "email", subject: "Next steps", body: "Hi, as discussed...", created_at: "2027-01-02T10:12:00Z" }];
    store.tables.events = [{ company_id: "co1", kind: "coach.session_summary_generated", subject: "sales_session:s7", payload: { summary: "Rewritten summary." } }];
    store.due = [{ ...(store.due[0] as Record<string, unknown>), attempts: 1 }];
    vi.mocked(sendSigned).mockResolvedValueOnce({ ok: true, status: 200, error: null });
    await GET(req);
    // Only the first try went out under id 31; the second closed as superseded and queued a new delivery.
    const bodies = vi.mocked(sendSigned).mock.calls.map((c) => JSON.parse(String(c[2])) as { id: string; data: unknown });
    expect(bodies.map((b) => b.id)).toEqual(["31"]);
    const attempts = store.inserts.filter((i) => i.table === "webhook_attempts").map((i) => i.row);
    expect(attempts[0]).toMatchObject({ attempt_no: 1, ok: false });
    expect(String(attempts[0]?.content_sha)).toMatch(/^[0-9a-f]{64}$/);
    expect(attempts[1]).toMatchObject({ attempt_no: 2, ok: true, status: null });
    expect(String(attempts[1]?.error)).toMatch(/call changed/);
    const queued = store.inserts.filter((i) => i.table === "webhook_deliveries").map((i) => i.row);
    expect(queued).toEqual([{ company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } }]);
  });
  it("a retry with the same content goes out under the same id", async () => {
    vi.mocked(sendSigned).mockResolvedValueOnce({ ok: false, status: 500, error: "HTTP 500" });
    await GET(req);
    store.due = [{ ...(store.due[0] as Record<string, unknown>), attempts: 1 }];
    vi.mocked(sendSigned).mockResolvedValueOnce({ ok: true, status: 200, error: null });
    await GET(req);
    const bodies = vi.mocked(sendSigned).mock.calls.map((c) => JSON.parse(String(c[2])) as { id: string; data: unknown });
    expect(bodies.map((b) => b.id)).toEqual(["31", "31"]);
    expect(bodies[1]?.data).toEqual(bodies[0]?.data);
    expect(store.inserts.filter((i) => i.table === "webhook_deliveries")).toEqual([]);
  });
});
