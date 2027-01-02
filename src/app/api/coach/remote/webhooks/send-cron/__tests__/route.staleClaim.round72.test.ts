import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 72 (claim 3). The fingerprint was stored only on the attempt row written AFTER the send. When a try reaches the
 * CRM but its attempt row is not written (the run hits maxDuration mid-batch: 50 sends x 10 s timeout > 300 s, or the
 * attempt insert fails, "Sent but not recorded"), the claim goes stale and closeStaleClaim records that attempt as
 * failed with NO content_sha ("it may have been sent"). The next retry then finds no earlier fingerprint and sends the
 * call's CURRENT content under the same delivery id: one id, two contents, and a CRM that de-duplicates on the id
 * keeps the stale first copy.
 *
 * Original header (cx71):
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
  failAttemptWrites: 0,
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
        if (table === "webhook_attempts" && store.failAttemptWrites > 0) {
          store.failAttemptWrites -= 1;
          return { error: { code: "57014", message: "canceling statement due to statement timeout" } };
        }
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

describe("cross-exam round 72: a try sent but not recorded leaves no fingerprint", () => {
  it("the retry after a stale claim must not send changed content under the same id", async () => {
    // Try 1 reaches the CRM (200, stored) but its attempt row is never written.
    store.failAttemptWrites = 1;
    vi.mocked(sendSigned).mockResolvedValueOnce({ ok: true, status: 200, error: null });
    await GET(req);
    // 10+ minutes later another run closes the stale claim exactly as closeStaleClaim does: failed, no content_sha.
    (store.tables.webhook_attempts ??= []).push({
      company_id: "co1", delivery_id: 31, attempt_no: 1, ok: false, status: null,
      error: "Claimed by a run that stopped before recording this attempt (it may have been sent); retried as the next attempt.",
    });
    // Meanwhile the rep writes a follow-up and the summary is rewritten (same transcript version).
    store.tables.remote_followup_drafts = [{ company_id: "co1", session_id: "s7", channel: "email", subject: "Next steps", body: "Hi, as discussed...", created_at: "2027-01-02T10:12:00Z" }];
    store.tables.events = [{ company_id: "co1", kind: "coach.session_summary_generated", subject: "sales_session:s7", payload: { summary: "Rewritten summary." } }];
    store.due = [{ ...(store.due[0] as Record<string, unknown>), attempts: 1 }];
    vi.mocked(sendSigned).mockResolvedValueOnce({ ok: true, status: 200, error: null });
    await GET(req);
    const bodies = vi.mocked(sendSigned).mock.calls.map((c) => JSON.parse(String(c[2])) as { id: string; data: unknown });
    const byId = new Map<string, unknown[]>();
    for (const b of bodies) byId.set(b.id, [...(byId.get(b.id) ?? []), JSON.stringify(b.data)]);
    // Claim 3: one delivery id never goes out with two different contents.
    for (const [id, contents] of byId) expect({ id, distinctContents: new Set(contents).size }).toEqual({ id, distinctContents: 1 });
  });
});
