import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ due: [] as unknown[], attempts: [] as Array<Record<string, unknown>>, claims: new Set<string>(), claimAt: "2026-11-20T10:00:00Z", claimBroken: false, hidden: new Set<string>(), hideBroken: false, hideArgs: [] as unknown[], attemptBroken: false }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: { p_session?: string }) => {
      if (fn !== "rss_call_hidden_for") return { data: db.due, error: null };
      db.hideArgs.push(args);
      return db.hideBroken ? { data: null, error: { message: "boom" } } : { data: db.hidden.has(String(args.p_session)), error: null };
    },
    from: (table: string) => ({
      select: () =>
        table === "remote_call_briefs"
          ? // the newer-brief check (cross-exam round 70): no newer brief in these calls
            { eq: () => ({ eq: () => ({ gt: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) }) }
          : table === "webhook_deliveries"
          ? // the later-delivery check (cross-exam round 69): nothing later is queued in these calls
            { eq: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ gt: () => ({ limit: async () => ({ data: [], error: null }) }) }) }) }) }) }
          : { eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { created_at: db.claimAt }, error: null }) }) }) }) },
      insert: async (row: Record<string, unknown>) => {
        if (table === "webhook_send_claims") {
          if (db.claimBroken) return { error: { code: "42P01", message: "missing" } };
          const k = `${row.delivery_id}:${row.attempt_no}`;
          if (db.claims.has(k)) return { error: { code: "23505", message: "dup" } };
          db.claims.add(k);
          return { error: null };
        }
        if (db.attemptBroken) return { error: { code: "XX000", message: "insert failed" } };
        db.attempts.push(row);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/coach/remote/webhooks", async (orig) => ({
  ...(await orig<typeof import("@/lib/coach/remote/webhooks")>()),
  sendSigned: vi.fn(async (url: string) => (url.includes("down") ? { ok: false, status: 503, error: "HTTP 503" } : { ok: true, status: 200, error: null })),
}));

vi.mock("@/lib/coach/remote/crmExport", () => {
  class CrmReadError extends Error {}
  return {
    CrmReadError,
    buildCrmCall: vi.fn(async (_a: unknown, _c: string, sid: string) => {
      if (sid === "s-broken") throw new CrmReadError("summary read failed: boom");
      if (sid === "s-gone") return null;
      return { call: { id: sid }, brief: { summary: "built at send time" } };
    }),
  };
});

import { GET } from "../route";
import { sendSigned } from "@/lib/coach/remote/webhooks";

const req = (auth?: string) => ({ headers: { get: (k: string) => (k.toLowerCase() === "authorization" ? (auth ?? null) : null) } }) as never;
const due = (id: number, url: string, attempts = 0) => ({ delivery_id: id, company_id: "co1", endpoint_id: "ep", url, event: "session.scored", payload: {}, created_at: "2026-11-20T10:00:00Z", attempts });

beforeEach(() => {
  process.env.CRON_SECRET = "c";
  process.env.RSS_WEBHOOK_SIGNING_SECRET = "m";
  db.due = [];
  db.attempts = [];
  db.claims = new Set();
  db.claimAt = new Date().toISOString();
  db.claimBroken = false;
  db.hidden = new Set();
  db.hideBroken = false;
  db.hideArgs = [];
  db.attemptBroken = false;
});

/**
 * 0611 (Gong C-PLAT-19, 2027-01-02): a call.brief_ready delivery is the whole call, filled in at send time from its id like
 * call.to_crm, and names the transcript version its brief came from. A hidden or private call is held back.
 */
describe("webhook send cron: call.brief_ready", () => {
  it("fills the call in at send time and adds the transcript version", async () => {
    db.due = [{ ...due(21, "https://crm.example.com"), event: "call.brief_ready", payload: { sessionId: "s7", transcriptVersion: 2 } }];
    const body = await (await GET(req("Bearer c"))).json();
    expect(body).toMatchObject({ delivered: 1 });
    const sent = String(vi.mocked(sendSigned).mock.calls.at(-1)![2]);
    expect(JSON.parse(sent)).toMatchObject({ id: "21", event: "call.brief_ready", data: { call: { id: "s7" }, brief: { summary: "built at send time" }, transcriptVersion: 2 } });
  });
  it("a call that is gone is sent as missing and still names its transcript version (cross-exam round 68)", async () => {
    vi.mocked(sendSigned).mockClear();
    db.due = [{ ...due(23, "https://crm.example.com"), event: "call.brief_ready", payload: { sessionId: "s-gone", transcriptVersion: 3 } }];
    await GET(req("Bearer c"));
    const sent = JSON.parse(String(vi.mocked(sendSigned).mock.calls.at(-1)![2]));
    expect(sent.data).toEqual({ call: { id: "s-gone" }, missing: true, transcriptVersion: 3 });
  });
  it("a call whose parts can't be read is not sent; a failed try is recorded so it retries", async () => {
    vi.mocked(sendSigned).mockClear();
    db.due = [{ ...due(22, "https://crm.example.com"), event: "call.brief_ready", payload: { sessionId: "s-broken", transcriptVersion: 1 } }];
    await GET(req("Bearer c"));
    expect(vi.mocked(sendSigned)).not.toHaveBeenCalled();
    expect(db.attempts).toEqual([{ company_id: "co1", delivery_id: 22, attempt_no: 1, ok: false, status: null, error: "Couldn't assemble the call; will retry." }]);
  });
  it("a hidden call is held back, not sent", async () => {
    vi.mocked(sendSigned).mockClear();
    db.hidden = new Set(["s8"]);
    db.due = [{ ...due(23, "https://crm.example.com"), event: "call.brief_ready", payload: { sessionId: "s8", transcriptVersion: 1 } }];
    const body = await (await GET(req("Bearer c"))).json();
    expect(body).toMatchObject({ held: 1, delivered: 0 });
    expect(vi.mocked(sendSigned)).not.toHaveBeenCalled();
  });
  it("other events are sent as queued, without a transcript version", async () => {
    vi.mocked(sendSigned).mockClear();
    db.due = [{ ...due(24, "https://crm.example.com"), event: "session.closed", payload: { sessionId: "s9" } }];
    await GET(req("Bearer c"));
    const sent = JSON.parse(String(vi.mocked(sendSigned).mock.calls.at(-1)![2]));
    expect(sent.data).toEqual({ sessionId: "s9" });
  });
});
