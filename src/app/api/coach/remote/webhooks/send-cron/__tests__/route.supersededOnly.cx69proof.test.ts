import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 69 (commit 280824c65): send-cron closes a call.brief_ready as "superseded" when ANY newer brief
 * exists in remote_call_briefs, and never checks that a newer call.brief_ready delivery exists for the same endpoint.
 * The newer delivery is not guaranteed: the 0611 trigger enqueues only for endpoints active and subscribed at the moment
 * the newer brief is written, and swallows any enqueue failure (exception when others -> warning). An endpoint paused
 * while the call was corrected, then resumed inside the 3-day window, has only the older delivery: it is closed with an
 * ok attempt ("goes in its own delivery") and the CRM never receives this call's brief at all.
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  due: [] as unknown[],
  attempts: [] as Array<Record<string, unknown>>,
  newerCheckFails: false,
}));

vi.mock("@/lib/supabase/admin", () => {
  function builder(table: string) {
    const filters: Array<[string, unknown]> = [];
    const above: Array<[string, number]> = [];
    let gtUsed = false;
    let order: { col: string; asc: boolean } | null = null;
    let lim = Infinity;
    const rows = () => {
      // A queued delivery row (webhook_deliveries) reads "payload->>key" as the route filters on it.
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
      gt: (c: string, v: number) => { above.push([c, v]); gtUsed = true; return b; },
      order: (c: string, o?: { ascending?: boolean }) => { order = { col: c, asc: o?.ascending !== false }; return b; },
      limit: (n: number) => { lim = n; return b; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) =>
        res(gtUsed && store.newerCheckFails ? { data: null, error: { message: "boom" } } : { data: rows(), error: null }),
      insert: async (row: Row) => {
        if (table === "webhook_attempts") store.attempts.push(row);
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
const delivery = (id: number, v: number) => ({ delivery_id: id, company_id: "co1", endpoint_id: "ep", url: "https://crm.example.com", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: v }, created_at: "2027-01-02T10:00:00Z", attempts: 0 });

beforeEach(() => {
  process.env.CRON_SECRET = "c";
  process.env.RSS_WEBHOOK_SIGNING_SECRET = "m";
  store.attempts = [];
  store.newerCheckFails = false;
  store.tables = {
    coaching_sessions: [{ id: "s7", company_id: "co1", agent_id: "r1", started_at: "2027-01-02T09:00:00Z", context: "phone", client_label: null, outcome: null }],
    profiles: [{ id: "r1", company_id: "co1", full_name: "Rep" }],
    remote_call_briefs: [
      { session_id: "s7", company_id: "co1", transcript_version: 1, key_points: ["v1 point"], next_steps: ["v1 step"] },
      { session_id: "s7", company_id: "co1", transcript_version: 2, key_points: ["v2 point"], next_steps: ["v2 step"] },
    ],
  };
  vi.mocked(sendSigned).mockClear();
});

type Sent = { deliveryId?: number; data: { transcriptVersion?: number; brief?: { keyPoints?: string[] } } };
const sentBodies = () => vi.mocked(sendSigned).mock.calls.map((c) => JSON.parse(String(c[2])) as Sent);

describe("cross-exam round 69: a superseded call.brief_ready must have a newer delivery to defer to", () => {
  it("the only queued delivery for this endpoint (v1; the v2 brief enqueued nothing for it) still sends", async () => {
    // remote_call_briefs holds v1 and v2; webhook_deliveries holds only the v1 delivery for this endpoint.
    store.tables.webhook_deliveries = [{ id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } }];
    store.due = [delivery(31, 1)];
    const res = await GET(req);
    const body = (await res.json()) as { superseded?: number; delivered?: number };
    expect(body.superseded ?? 0).toBe(0);
    expect(vi.mocked(sendSigned)).toHaveBeenCalledTimes(1);
    // It carries the newest brief, and says so: labelled with the version it carries, not the one it was queued for.
    expect(sentBodies().map((b) => [b.data.transcriptVersion, b.data.brief?.keyPoints])).toEqual([[2, ["v2 point"]]]);
  });

  it("a later call.brief_ready queued for the same endpoint and call still closes the older one", async () => {
    store.tables.webhook_deliveries = [
      { id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } },
      { id: 32, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 2 } },
    ];
    store.due = [delivery(31, 1)];
    const body = (await (await GET(req)).json()) as { superseded?: number };
    expect(body.superseded).toBe(1);
    expect(vi.mocked(sendSigned)).not.toHaveBeenCalled();
  });

  it("a later delivery for ANOTHER endpoint does not close this one", async () => {
    store.tables.webhook_deliveries = [
      { id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } },
      { id: 32, company_id: "co1", endpoint_id: "ep-other", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 2 } },
    ];
    store.due = [delivery(31, 1)];
    const body = (await (await GET(req)).json()) as { superseded?: number };
    expect(body.superseded ?? 0).toBe(0);
    expect(vi.mocked(sendSigned)).toHaveBeenCalledTimes(1);
  });
});
