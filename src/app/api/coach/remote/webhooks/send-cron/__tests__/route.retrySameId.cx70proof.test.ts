import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 70 (commit 94db8f95a). A call.brief_ready with no later delivery for its endpoint is now sent with the
 * call's NEWEST brief and labelled with that version. But it is sent under its OWN delivery id, and webhooks.ts's contract
 * (webhookBody) is "`id` is the delivery id: the same id on a retry, so receivers can de-duplicate".
 *
 * Scenario: delivery 31 (v1) attempt 1 reached the CRM, which stored it and timed out / answered 500 (recorded as failed).
 * The call is corrected while the endpoint is paused, so the 0611 trigger queues nothing for it (v2). The endpoint is
 * resumed; attempt 2 of delivery 31 goes out with the v2 brief, labelled 2, under id "31". A receiver that de-duplicates
 * on id (as told to) drops it: the CRM keeps the v1 brief, and the two bodies with id 31 carry different content.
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
    remote_call_briefs: [
      { session_id: "s7", company_id: "co1", transcript_version: 1, key_points: ["v1 point"], next_steps: [] },
      { session_id: "s7", company_id: "co1", transcript_version: 2, key_points: ["v2 point"], next_steps: [] },
    ],
    // Only the v1 delivery: the endpoint was paused when v2's brief was written.
    webhook_deliveries: [{ id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } }],
  };
  // Attempt 1 already went out (the CRM answered 500 after storing it): this run is attempt 2 of the same delivery id.
  store.due = [{ delivery_id: 31, company_id: "co1", endpoint_id: "ep", url: "https://crm.example.com", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 }, created_at: "2027-01-02T10:00:00Z", attempts: 1 }];
  vi.mocked(sendSigned).mockClear();
});

describe("cross-exam round 70: a retried delivery id never carries different content", () => {
  it("attempt 2 of delivery 31 does not go out as id 31 labelled (and carrying) v2 after attempt 1 carried v1", async () => {
    await GET(req);
    const bodies = vi.mocked(sendSigned).mock.calls.map((c) => JSON.parse(String(c[2])) as { id: string; data: { transcriptVersion?: number } });
    // The newer brief must reach the CRM under an id it has not seen (a new delivery), not as a "retry" it will drop.
    expect(bodies.filter((b) => b.id === "31" && b.data.transcriptVersion !== 1)).toEqual([]);
  });
});
