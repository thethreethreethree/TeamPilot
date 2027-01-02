import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 72: the fingerprint checks that survived mutation. A retry compares against the newest earlier try
 * that kept a fingerprint (on its claim or its attempt row), not merely the newest try; an earlier try that can't be
 * read sends nothing; a read that failed keeps no fingerprint; and before 0617/0618 are applied the claim and the
 * attempt are still written without one.
 */
type Row = Record<string, unknown>;
const store = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  due: [] as unknown[],
  selectError: {} as Record<string, { code: string; message: string } | undefined>,
  noShaColumn: new Set<string>(),
}));

vi.mock("@/lib/supabase/admin", () => {
  function builder(table: string) {
    const filters: Array<[string, unknown]> = [];
    const above: Array<[string, number]> = [];
    let order: { col: string; asc: boolean } | null = null;
    let lim = Infinity;
    let cols = "";
    const rows = () => {
      const val = (x: Record<string, unknown>, c: string) => (c.startsWith("payload->>") ? String((x.payload as Record<string, unknown> | null)?.[c.slice(10)] ?? "") : x[c]);
      let r = (store.tables[table] ?? []).filter((x) => filters.every(([c, v]) => val(x, c) === v) && above.every(([c, v]) => Number(val(x, c)) > v));
      if (order) {
        const { col, asc } = order;
        r = [...r].sort((a, b) => (Number(a[col]) - Number(b[col])) * (asc ? 1 : -1));
      }
      return r.slice(0, lim);
    };
    const err = () => (cols.includes("content_sha") ? store.selectError[table] : undefined);
    const b: Record<string, unknown> = {
      select: (c: string) => { cols = c ?? ""; return b; },
      eq: (c: string, v: unknown) => { filters.push([c, v]); return b; },
      gt: (c: string, v: number) => { above.push([c, v]); return b; },
      order: (c: string, o?: { ascending?: boolean }) => { order = { col: c, asc: o?.ascending !== false }; return b; },
      limit: (n: number) => { lim = n; return b; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => res(err() ? { data: null, error: err() } : { data: rows(), error: null }),
      insert: async (row: Row) => {
        if (store.noShaColumn.has(table) && "content_sha" in row) return { error: { code: "42703", message: `column "content_sha" of relation "${table}" does not exist` } };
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
const due = (attempts: number) => [{ delivery_id: 31, company_id: "co1", endpoint_id: "ep", url: "https://crm.example.com", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 }, created_at: "2027-01-02T10:00:00Z", attempts }];
const SHA_OTHER = "a".repeat(64);

beforeEach(() => {
  process.env.CRON_SECRET = "c";
  process.env.RSS_WEBHOOK_SIGNING_SECRET = "m";
  store.selectError = {};
  store.noShaColumn = new Set();
  store.tables = {
    coaching_sessions: [{ id: "s7", company_id: "co1", agent_id: "r1", started_at: "2027-01-02T09:00:00Z", context: "phone", client_label: null, outcome: null }],
    profiles: [{ id: "r1", company_id: "co1", full_name: "Rep" }],
    remote_call_briefs: [{ session_id: "s7", company_id: "co1", transcript_version: 1, key_points: ["v1 point"], next_steps: [] }],
    events: [{ company_id: "co1", kind: "coach.session_summary_generated", subject: "sales_session:s7", payload: { summary: "First summary." } }],
    remote_followup_drafts: [],
    webhook_deliveries: [{ id: 31, company_id: "co1", endpoint_id: "ep", event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 1 } }],
  };
  vi.mocked(sendSigned).mockReset();
  vi.mocked(sendSigned).mockResolvedValue({ ok: true, status: 200, error: null });
});

describe("cross-exam round 72: the fingerprint of what a try sent", () => {
  it("is kept on the claim, taken before sending", async () => {
    store.due = due(0);
    await GET(req);
    const claim = store.tables.webhook_send_claims?.[0];
    expect(typeof claim?.content_sha).toBe("string");
    expect(claim?.content_sha).toBe(store.tables.webhook_attempts?.[0]?.content_sha);
  });
  it("a retry compares with the newest try that kept one, past a newer try that kept none", async () => {
    // Try 1 sent something else (its claim kept that); try 2's assembly failed (no fingerprint, nothing sent).
    store.tables.webhook_send_claims = [{ delivery_id: 31, attempt_no: 1, company_id: "co1", content_sha: SHA_OTHER }, { delivery_id: 31, attempt_no: 2, company_id: "co1" }];
    store.tables.webhook_attempts = [{ company_id: "co1", delivery_id: 31, attempt_no: 1, ok: false, status: 500 }, { company_id: "co1", delivery_id: 31, attempt_no: 2, ok: false, status: null }];
    store.due = due(2);
    await GET(req);
    expect(sendSigned).not.toHaveBeenCalled();
    expect((store.tables.webhook_deliveries ?? []).length).toBe(2);
  });
  it("an earlier try that can't be read sends nothing", async () => {
    store.tables.webhook_attempts = [{ company_id: "co1", delivery_id: 31, attempt_no: 1, ok: false, status: 500 }];
    store.selectError.webhook_attempts = { code: "57014", message: "canceling statement due to statement timeout" };
    store.due = due(1);
    await GET(req);
    expect(sendSigned).not.toHaveBeenCalled();
    const a = store.tables.webhook_attempts.find((x) => x.attempt_no === 2);
    expect(a?.error).toBe("Couldn't check what the earlier try sent; will retry.");
    expect(a && "content_sha" in a).toBe(false);
  });
  it("an earlier claim that can't be read sends nothing either", async () => {
    store.tables.webhook_attempts = [{ company_id: "co1", delivery_id: 31, attempt_no: 1, ok: false, status: 500 }];
    store.selectError.webhook_send_claims = { code: "57014", message: "canceling statement due to statement timeout" };
    store.due = due(1);
    await GET(req);
    expect(sendSigned).not.toHaveBeenCalled();
  });
  it("before the columns exist, the claim and the attempt are written without a fingerprint and the try is sent", async () => {
    store.noShaColumn = new Set(["webhook_send_claims", "webhook_attempts"]);
    store.due = due(0);
    await GET(req);
    expect(sendSigned).toHaveBeenCalledTimes(1);
    expect(store.tables.webhook_send_claims?.length).toBe(1);
    expect(store.tables.webhook_attempts?.length).toBe(1);
    expect(store.tables.webhook_attempts?.[0]?.ok).toBe(true);
  });
  it("a missing column on the earlier reads doesn't stop the send", async () => {
    store.tables.webhook_attempts = [{ company_id: "co1", delivery_id: 31, attempt_no: 1, ok: false, status: 500 }];
    store.selectError.webhook_attempts = { code: "42703", message: 'column webhook_attempts.content_sha does not exist' };
    store.selectError.webhook_send_claims = { code: "42703", message: 'column webhook_send_claims.content_sha does not exist' };
    store.due = due(1);
    await GET(req);
    expect(sendSigned).toHaveBeenCalledTimes(1);
  });
});
