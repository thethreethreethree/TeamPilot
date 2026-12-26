import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Support requests (C-COM-14, 2026-12-26; 0602): a report sent to EloState support, the sender's reply, and support's
 * inbox and answers. A scriptable fake stands in for the caller's RLS client; RLS itself is proven by
 * scripts/sql/probes/0602-support-requests.rls.sql.
 */
type Call = { table: string; op: string; payload?: unknown; eqs: Array<[string, unknown]>; ins: Array<[string, unknown]>; orders: Array<[string, unknown]> };
const st = vi.hoisted(() => ({
  ctx: { userId: "u1", companyId: "co1", role: "member", isAdmin: false } as null | { userId: string; companyId: string; role: string; isAdmin: boolean },
  authThrows: false,
  calls: [] as Call[],
  answer: (() => ({ data: null, error: null })) as (c: Call) => { data: unknown; error: unknown },
  rpc: { data: [] as unknown, error: null as unknown },
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/mentions/emit", () => ({ emitMentionEvents: vi.fn() }));
// The real vendor gate (requireVendorAdmin), with the vendor company named "vendor" here.
vi.hoisted(() => {
  process.env.CARE_DEFAULT_TENANT_ID = "vendor";
});
vi.mock("@/lib/supabase/auth-helpers", () => {
  class AuthReadError extends Error {}
  return {
    AuthReadError,
    getCurrentAuthContext: async () => {
      if (st.authThrows) throw new AuthReadError("down");
      return st.ctx;
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => {
    const from = (table: string) => {
      const c: Call = { table, op: "select", eqs: [], ins: [], orders: [] };
      const q: Record<string, unknown> = {};
      const done = () => {
        st.calls.push(c);
        return st.answer(c);
      };
      q.select = () => {
        if (c.op === "select") c.op = "select";
        return q;
      };
      q.insert = (p: unknown) => {
        c.op = "insert";
        c.payload = p;
        return q;
      };
      q.eq = (k: string, v: unknown) => (c.eqs.push([k, v]), q);
      q.in = (k: string, v: unknown) => (c.ins.push([k, v]), q);
      q.order = (k: string, o?: unknown) => (c.orders.push([k, o ?? null]), q);
      q.limit = () => q;
      q.range = () => q;
      q.single = async () => done();
      q.maybeSingle = async () => done();
      q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(done()).then(res, rej);
      return q;
    };
    return {
      auth: { getUser: async () => ({ data: { user: st.ctx ? { id: st.ctx.userId } : null } }) },
      from,
      rpc: async () => st.rpc,
    };
  }),
}));

import { GET as listFeedback, POST as fileFeedback } from "../route";
import { POST as send } from "../[id]/support/route";
import { POST as reply } from "../[id]/support/reply/route";
import { GET as inbox } from "../../admin/support/route";
import { GET as detail, POST as answer } from "../../admin/support/[id]/route";
import { GET as waitingCount } from "../../admin/support/waiting/route";
import { GET as myAnswers } from "../support-answers/route";

const FID = "bd19836d-db62-411c-85ab-251ccaca5645";
const RID = "5e000000-0000-4000-8000-000000000001";
const req = (body?: unknown, url = "http://x/api") => ({ nextUrl: new URL(url), url, headers: new Headers(), json: async () => body }) as never;
const p = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  st.ctx = { userId: "u1", companyId: "co1", role: "member", isAdmin: false };
  st.authThrows = false;
  st.calls = [];
  st.answer = () => ({ data: null, error: null });
  st.rpc = { data: [], error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
const profileOk = (c: Call) => (c.table === "profiles" ? { data: { company_id: "co1" }, error: null } : null);

describe("POST /api/feedback with to_support", () => {
  const FILE = { kind: "bug", title: "Export is blank", page_path: "/dashboard" };
  it("allowed: saves the report, sends it, and says supportSent true", async () => {
    st.answer = (c) => profileOk(c) ?? (c.table === "feedback" ? { data: { id: FID, status: "open", created_at: "t" }, error: null } : { data: null, error: null });
    const res = await fileFeedback(req({ ...FILE, to_support: true }));
    expect(await res.json()).toMatchObject({ id: FID, supportSent: true });
    expect(st.calls.find((c) => c.table === "support_requests")?.payload).toEqual({ company_id: "co1", feedback_id: FID, sent_by: "u1" });
  });
  it("a send that fails keeps the report and says supportSent false; a repeat counts as sent", async () => {
    st.answer = (c) => profileOk(c) ?? (c.table === "feedback" ? { data: { id: FID, status: "open", created_at: "t" }, error: null } : { data: null, error: { code: "XX000", message: "down" } });
    const res = await fileFeedback(req({ ...FILE, to_support: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: FID, supportSent: false });
    st.answer = (c) => profileOk(c) ?? (c.table === "feedback" ? { data: { id: FID, status: "open", created_at: "t" }, error: null } : { data: null, error: { code: "23505", message: "dup" } });
    expect(await (await fileFeedback(req({ ...FILE, to_support: true }))).json()).toMatchObject({ supportSent: true });
  });
  it("unticked: nothing is sent and the answer has no supportSent", async () => {
    st.answer = (c) => profileOk(c) ?? { data: { id: FID, status: "open", created_at: "t" }, error: null };
    const j = await (await fileFeedback(req(FILE))).json();
    expect(j).not.toHaveProperty("supportSent");
    expect(st.calls.some((c) => c.table === "support_requests")).toBe(false);
  });
});

describe("GET /api/feedback adds each report's support thread", () => {
  it("allowed: a sent report carries its thread and latest status; an unsent one carries null", async () => {
    const F2 = "bd19836d-db62-411c-85ab-251ccaca5646";
    st.answer = (c) =>
      profileOk(c) ??
      (c.table === "feedback"
        ? { data: [{ id: FID }, { id: F2 }], error: null }
        : c.table === "support_requests"
          ? { data: [{ id: RID, feedback_id: FID, sent_at: "2026-12-26T01:00:00Z" }], error: null }
          : { data: [{ request_id: RID, status: "looking_into_it", note: "On it", by_support: true, at: "2026-12-26T02:00:00Z" }, { request_id: RID, status: null, note: "Safari", by_support: false, at: "2026-12-26T03:00:00Z" }], error: null });
    const j = await (await listFeedback(req(undefined, "http://x/api/feedback?mine=1"))).json();
    expect(j.feedback[0].support).toMatchObject({ requestId: RID, status: "looking_into_it" });
    expect(j.feedback[0].support.events).toHaveLength(2);
    expect(j.feedback[1].support).toBeNull();
    // Each read names exactly the ids it is for: the listed reports, then the sent report's request.
    expect(st.calls.find((c) => c.table === "support_requests")?.ins).toEqual([["feedback_id", [FID, F2]]]);
    expect(st.calls.find((c) => c.table === "support_request_events")?.ins).toEqual([["request_id", [RID]]]);
    // The thread is read oldest first: the latest status is the last one set (cross-exam round 50).
    expect(st.calls.find((c) => c.table === "support_request_events")?.orders).toEqual([["id", { ascending: true }]]);
  });
  it("a failed support read says supportFailed, never 'not sent'", async () => {
    st.answer = (c) => profileOk(c) ?? (c.table === "feedback" ? { data: [{ id: FID }], error: null } : { data: null, error: { message: "down" } });
    const j = await (await listFeedback(req(undefined, "http://x/api/feedback?mine=1"))).json();
    expect(j.supportFailed).toBe(true);
    expect(j.feedback[0]).not.toHaveProperty("support");
  });
});

describe("POST /api/feedback/:id/support", () => {
  it("allowed: sends; a second press answers already", async () => {
    expect(await (await send(req(), p(FID))).json()).toEqual({ sent: true });
    st.answer = () => ({ data: null, error: { code: "23505", message: "dup" } });
    expect(await (await send(req(), p(FID))).json()).toEqual({ sent: true, already: true });
  });
  it("refused: someone else's report is 403; signed out is 401; a failed sign-in read is 500; a bad id is 404", async () => {
    st.answer = () => ({ data: null, error: { code: "42501", message: "rls" } });
    const r = await send(req(), p(FID));
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatch(/Only the person who filed a report/);
    st.ctx = null;
    expect((await send(req(), p(FID))).status).toBe(401);
    st.authThrows = true;
    expect((await send(req(), p(FID))).status).toBe(500);
    expect((await send(req(), p("nope"))).status).toBe(404);
  });
});

describe("POST /api/feedback/:id/support/reply", () => {
  it("allowed: the sender's note is added, with no status", async () => {
    st.answer = (c) => (c.table === "support_requests" ? { data: { id: RID, sent_by: "u1" }, error: null } : { data: null, error: null });
    const r = await reply(req({ note: "Happens on Safari" }), p(FID));
    expect(await r.json()).toEqual({ replied: true });
    expect(st.calls.find((c) => c.op === "insert")?.payload).toEqual({ request_id: RID, status: null, note: "Happens on Safari", by_id: "u1", by_support: false });
  });
  it("refused: not sent is 404, a colleague is 403, an empty note is 400", async () => {
    expect((await reply(req({ note: "x" }), p(FID))).status).toBe(404);
    st.answer = (c) => (c.table === "support_requests" ? { data: { id: RID, sent_by: "someone-else" }, error: null } : { data: null, error: null });
    expect((await reply(req({ note: "x" }), p(FID))).status).toBe(403);
    expect((await reply(req({ note: "   " }), p(FID))).status).toBe(400);
    expect(st.calls.some((c) => c.op === "insert")).toBe(false);
  });
});

describe("EloState support's inbox and answers", () => {
  const vendor = () => (st.ctx = { userId: "v1", companyId: "vendor", role: "admin", isAdmin: true });
  it("refused: a customer admin gets 403 from the inbox, a request and an answer", async () => {
    st.ctx = { userId: "a1", companyId: "co1", role: "admin", isAdmin: true };
    const refused = await inbox(req());
    expect(refused.status).toBe(403);
    expect((await refused.json()).error).toBe("The support inbox is for EloState staff only.");
    expect((await detail(req(), p(RID))).status).toBe(403);
    expect((await answer(req({ status: "fixed" }), p(RID))).status).toBe(403);
    expect(st.calls.length).toBe(0);
  });
  it("allowed: support reads the inbox, opens a request and answers with a status and a note", async () => {
    vendor();
    st.rpc = { data: [{ id: RID, title: "Export is blank" }], error: null };
    expect(await (await inbox(req())).json()).toEqual({ requests: [{ id: RID, title: "Export is blank" }], capped: false });
    st.answer = (c) =>
      c.table === "support_requests"
        ? { data: { id: RID, feedback_id: FID, sent_at: "s" }, error: null }
        : c.table === "feedback"
          ? { data: { id: FID, body: "b", page_path: "/x", payload: {}, created_at: "t" }, error: null }
          : { data: [{ status: "received", note: "", by_support: true, at: "a" }], error: null };
    const d = await (await detail(req(), p(RID))).json();
    expect(d.events).toEqual([{ status: "received", note: "", bySupport: true, at: "a" }]);
    st.answer = () => ({ data: null, error: null });
    expect(await (await answer(req({ status: "fixed", note: "Shipped" }), p(RID))).json()).toEqual({ saved: true });
    expect(st.calls.at(-1)?.payload).toEqual({ request_id: RID, status: "fixed", note: "Shipped", by_id: "v1", by_support: true });
  });
  it("an answer with neither status nor note is 400; an unknown request is 404; a failed inbox read is 500", async () => {
    vendor();
    expect((await answer(req({ note: "" }), p(RID))).status).toBe(400);
    st.answer = () => ({ data: null, error: { code: "23503", message: "fk" } });
    expect((await answer(req({ status: "fixed" }), p(RID))).status).toBe(404);
    st.rpc = { data: null, error: { message: "down" } };
    expect((await inbox(req())).status).toBe(500);
  });
  it("the database refusing support is a 403 in words, never an empty inbox or a 500 (cross-exam round 50)", async () => {
    vendor();
    st.rpc = { data: null, error: { code: "42501", message: "support inbox is for EloState support only" } };
    const r = await inbox(req());
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "The database does not count this account as EloState support, so the inbox can't be read." });
    st.answer = () => ({ data: null, error: { code: "42501", message: "rls" } });
    const a = await answer(req({ status: "fixed" }), p(RID));
    expect(a.status).toBe(403);
    expect((await a.json()).error).toBe("The database does not count this account as EloState support, so it can't answer here.");
  });
  it("500 requests says capped; fewer does not (cross-exam round 50)", async () => {
    vendor();
    st.rpc = { data: Array.from({ length: 500 }, (_, i) => ({ id: String(i) })), error: null };
    expect((await (await inbox(req())).json()).capped).toBe(true);
    st.rpc = { data: Array.from({ length: 499 }, (_, i) => ({ id: String(i) })), error: null };
    expect((await (await inbox(req())).json()).capped).toBe(false);
  });
  it("both routes that add to a thread declare the window the reply box holds a lost press for (cross-exam round 50)", async () => {
    const { SUPPORT_WRITE_MAX_S } = await import("@/lib/support/supportRequests");
    expect((await import("../[id]/support/reply/route")).maxDuration).toBe(SUPPORT_WRITE_MAX_S);
    expect((await import("../../admin/support/[id]/route")).maxDuration).toBe(SUPPORT_WRITE_MAX_S);
  });
});

describe("the support counts on the sidebar (C-COM-14 notifications, 2026-12-26)", () => {
  const vendor = () => (st.ctx = { userId: "v1", companyId: "vendor", role: "admin", isAdmin: true });
  it("support's count: never answered, or written to again after the answer; answered ones do not count", async () => {
    vendor();
    st.rpc = {
      data: [
        { status: null, answered_at: null, last_reply_at: null },
        { status: "need_more_info", answered_at: "2026-12-26T03:00:00Z", last_reply_at: "2026-12-26T04:00:00Z" },
        { status: "fixed", answered_at: "2026-12-26T05:00:00Z", last_reply_at: "2026-12-26T04:00:00Z" },
        { status: null, answered_at: "2026-12-26T05:00:00Z", last_reply_at: null },
      ],
      error: null,
    };
    expect(await (await waitingCount(req())).json()).toEqual({ waiting: 2, atLeast: false });
    st.rpc = { data: Array.from({ length: 500 }, () => ({ status: null })), error: null };
    expect(await (await waitingCount(req())).json()).toEqual({ waiting: 500, atLeast: true });
    // Waiting requests are listed first (0604): 500 rows with 3 waiting means exactly 3, not "3+" (cross-exam round 51).
    st.rpc = { data: Array.from({ length: 500 }, (_, i) => (i < 3 ? { status: null } : { status: "fixed", answered_at: "2026-12-26T05:00:00Z", last_reply_at: null })), error: null };
    expect(await (await waitingCount(req())).json()).toEqual({ waiting: 3, atLeast: false });
  });
  it("support's count is refused to a customer admin, says the database's refusal, and a failed read is a 500, never a zero", async () => {
    st.ctx = { userId: "a1", companyId: "co1", role: "admin", isAdmin: true };
    expect((await waitingCount(req())).status).toBe(403);
    vendor();
    st.rpc = { data: null, error: { code: "42501", message: "no" } };
    expect((await waitingCount(req())).status).toBe(403);
    st.rpc = { data: null, error: { message: "down" } };
    const r = await waitingCount(req());
    expect(r.status).toBe(500);
    expect(await r.json()).not.toHaveProperty("waiting");
  });
  it("the sender's answers: only requests they sent from their company, the latest support answer on each", async () => {
    st.answer = (c) =>
      c.table === "support_requests"
        ? { data: [{ id: "q1", feedback_id: "f1" }, { id: "q2", feedback_id: "f2" }, { id: "q3", feedback_id: "f-old" }], error: null }
        : c.table === "feedback"
          ? { data: [{ id: "f1" }, { id: "f2" }], error: null }
          : { data: [{ request_id: "q1", at: "2026-12-26T03:00:00Z" }, { request_id: "q1", at: "2026-12-26T05:00:00Z" }], error: null };
    expect(await (await myAnswers(req())).json()).toEqual({ answers: [{ feedbackId: "f1", at: "2026-12-26T05:00:00Z" }] });
    const reqs = st.calls.find((c) => c.table === "support_requests")!;
    expect(reqs.eqs).toEqual([["sent_by", "u1"], ["company_id", "co1"]]);
    const evs = st.calls.find((c) => c.table === "support_request_events")!;
    expect(evs.eqs).toEqual([["by_support", true]]);
    // A report older than the newest My feedback shows (f-old) is left out: its answer has no row to open (cross-exam round 51).
    expect(evs.ins).toEqual([["request_id", ["q1", "q2"]]]);
    const own = st.calls.find((c) => c.table === "feedback")!;
    expect(own.eqs).toEqual([["company_id", "co1"], ["author_id", "u1"]]);
    expect(own.orders).toEqual([["created_at", { ascending: false }]]);
  });
  it("the sender's answers: signed out is 401, a failed account read is 500, a failed read is 500 and never an empty list", async () => {
    st.ctx = null;
    expect((await myAnswers(req())).status).toBe(401);
    st.ctx = { userId: "u1", companyId: "co1", role: "member", isAdmin: false };
    st.authThrows = true;
    expect((await myAnswers(req())).status).toBe(500);
    st.authThrows = false;
    st.answer = (c) => (c.table === "support_requests" ? { data: [{ id: "q1", feedback_id: "f1" }], error: null } : c.table === "feedback" ? { data: [{ id: "f1" }], error: null } : { data: null, error: { message: "down" } });
    const r = await myAnswers(req());
    expect(r.status).toBe(500);
    expect(await r.json()).not.toHaveProperty("answers");
    st.answer = () => ({ data: null, error: { message: "down" } });
    expect((await myAnswers(req())).status).toBe(500);
    // A failed read of their own reports is a 500 too, never an empty list.
    st.answer = (c) => (c.table === "support_requests" ? { data: [{ id: "q1", feedback_id: "f1" }], error: null } : { data: null, error: { message: "down" } });
    expect((await myAnswers(req())).status).toBe(500);
  });
  it("nothing sent: an empty list, without reading answers", async () => {
    st.answer = () => ({ data: [], error: null });
    expect(await (await myAnswers(req())).json()).toEqual({ answers: [] });
    expect(st.calls.some((c) => c.table === "support_request_events")).toBe(false);
  });
});
