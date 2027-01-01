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
  queued: [] as Array<Record<string, unknown>>,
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
        if (table === "webhook_deliveries") store.queued.push(row);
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
  store.queued = [];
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
  it("the only queued delivery for this endpoint (v1; the v2 brief enqueued nothing for it): v2 is queued for this endpoint and v1 closes", async () => {
    // remote_call_briefs holds v1 and v2; webhook_deliveries holds only the v1 delivery for this endpoint.
    store.tables.webhook_deliveries = [{ id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } }];
    store.due = [delivery(31, 1)];
    const res = await GET(req);
    const body = (await res.json()) as { superseded?: number; delivered?: number };
    // Review round 70: delivery 31 never goes out with the v2 brief (a CRM de-duplicating on the id would drop it); v2
    // gets its own delivery for this endpoint, sent on a later run with its own id.
    expect(body.superseded).toBe(1);
    expect(vi.mocked(sendSigned)).not.toHaveBeenCalled();
    expect(store.queued).toEqual([{ company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 2 } }]);
    expect(sentBodies()).toEqual([]);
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

  it("a later delivery for ANOTHER endpoint does not count: v2 is queued for this one", async () => {
    store.tables.webhook_deliveries = [
      { id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } },
      { id: 32, company_id: "co1", endpoint_id: "ep-other", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 2 } },
    ];
    store.due = [delivery(31, 1)];
    const body = (await (await GET(req)).json()) as { superseded?: number };
    expect(body.superseded).toBe(1);
    expect(store.queued).toEqual([expect.objectContaining({ endpoint_id: "ep", payload: { sessionId: "s7", transcriptVersion: 2 } })]);
    expect(vi.mocked(sendSigned)).not.toHaveBeenCalled();
  });

  it("the delivery of the newest version is sent with its own version's brief", async () => {
    store.tables.webhook_deliveries = [{ id: 40, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 2 } }];
    store.due = [delivery(40, 2)];
    await GET(req);
    expect(vi.mocked(sendSigned).mock.calls.map((c) => { const j = JSON.parse(String(c[2])) as { id: string } & Sent; return [j.id, j.data.transcriptVersion, j.data.brief?.keyPoints]; })).toEqual([["40", 2, ["v2 point"]]]);
    expect(store.queued).toEqual([]);
  });
});

describe("review round 70: call.to_crm carries no brief version", () => {
  it("a call.to_crm is sent with the newest brief and no transcriptVersion label", async () => {
    store.tables.webhook_deliveries = [];
    store.due = [{ ...delivery(50, 1), event: "call.to_crm", payload: { sessionId: "s7" } }];
    await GET(req);
    const bodies = sentBodies();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.data.brief?.keyPoints).toEqual(["v2 point"]);
    expect("transcriptVersion" in bodies[0]!.data).toBe(false);
  });
});
