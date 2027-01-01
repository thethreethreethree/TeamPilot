import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 68: a call.brief_ready delivery names the transcript version its brief was written from, but the
 * content is assembled by the REAL buildCrmCall, which always reads the NEWEST brief. A call corrected inside the
 * 10-minute wait had two queued deliveries (v1, v2); both went out, the one labelled transcriptVersion 1 carrying the v2
 * brief. Now the older one is closed without sending (an ok attempt that says why), and the newest is sent as itself.
 * Uses the real crmExport over a small faithful fake of the builder.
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
// What is due is also what is queued (review round 69: the newer-delivery check reads webhook_deliveries).
const queue = (...ds: Array<ReturnType<typeof delivery>>) => {
  store.due = ds;
  store.tables.webhook_deliveries = ds.map((x) => ({ id: x.delivery_id, company_id: x.company_id, endpoint_id: x.endpoint_id, event: x.event, payload: x.payload }));
};

type Sent = { deliveryId?: number; data: { transcriptVersion?: number; brief?: { keyPoints?: string[] } } };
const sentBodies = () => vi.mocked(sendSigned).mock.calls.map((c) => JSON.parse(String(c[2])) as Sent);

describe("cross-exam round 68: call.brief_ready version label vs content", () => {
  it("a delivery labelled transcriptVersion 1 never carries the version-2 brief", async () => {
    queue(delivery(31, 1), delivery(32, 2));
    await GET(req);
    const mislabelled = sentBodies().filter((b) => b.data.transcriptVersion === 1 && (b.data.brief?.keyPoints ?? []).includes("v2 point"));
    expect(mislabelled).toEqual([]);
  });

  it("the older version is closed with an ok attempt that says why, and the newest is sent as itself", async () => {
    queue(delivery(31, 1), delivery(32, 2));
    const res = await GET(req);
    const body = (await res.json()) as { superseded?: number; delivered?: number };
    expect(body.superseded).toBe(1);
    expect(body.delivered).toBe(1);
    const sent = sentBodies();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.data.transcriptVersion).toBe(2);
    expect(sent[0]!.data.brief?.keyPoints).toEqual(["v2 point"]);
    const a31 = store.attempts.find((a) => a.delivery_id === 31);
    expect(a31).toMatchObject({ ok: true, status: null });
    expect(String(a31?.error)).toBe("Not sent, because a newer summary of this call goes in its own delivery");
  });

  it("a failed check for a newer brief sends nothing and records a failed attempt, so it retries", async () => {
    queue(delivery(31, 1));
    store.newerCheckFails = true;
    await GET(req);
    expect(vi.mocked(sendSigned)).not.toHaveBeenCalled();
    expect(store.attempts).toEqual([expect.objectContaining({ delivery_id: 31, ok: false, error: "Couldn't check for a newer summary of this call; will retry." })]);
  });

  it("a delivery with no newer brief is sent as before", async () => {
    queue(delivery(32, 2));
    await GET(req);
    expect(sentBodies().map((b) => b.data.transcriptVersion)).toEqual([2]);
  });
});
