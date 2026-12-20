import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Dial from EloState (D13): starting a call makes the rep's phone call and a one-call Telnyx login; ringing checks the
 * signed ticket and that the call is still the caller's own active phone call. Off until every setting is made and the
 * company is switched on, and it says so.
 */
const CALL = "6b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const st = vi.hoisted(() => ({
  ctx: { userId: "rep1", companyId: "co1" } as { userId: string; companyId: string } | null,
  created: [] as unknown[],
  statuses: [] as unknown[],
  telnyx: [] as Array<{ fn: string; args: unknown[] }>,
  telnyxFail: false,
  tokenFail: false,
  row: null as Record<string, unknown> | null,
  counts: { minute: 0, day: 0 },
  countOps: [] as unknown[][],
  claims: new Set<string>(),
  claimCode: "" as string,
}));
// The service role: the per-person call counts and the ring claim (0554).
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "dial_step_claims")
        return {
          insert: async (row: { session_id: string; step: string }) => {
            if (st.claimCode) return { error: { code: st.claimCode, message: "x" } };
            const k = `${row.session_id}:${row.step}`;
            if (st.claims.has(k)) return { error: { code: "23505", message: "duplicate" } };
            st.claims.add(k);
            return { error: null };
          },
        };
      const ops: unknown[] = [];
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) b[m] = (...a: unknown[]) => (ops.push([m, ...a]), b);
      b.gte = (...a: unknown[]) => {
        ops.push(["gte", ...a]);
        st.countOps.push(ops);
        const recent = Date.now() - Date.parse(String(a[1])) < 120_000;
        return Promise.resolve({ count: recent ? st.counts.minute : st.counts.day, error: null });
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => st.ctx) }));
vi.mock("@/lib/data/salesCoach", () => ({
  createSession: vi.fn(async (a: unknown) => (st.created.push(a), { id: CALL })),
  setSessionStatus: vi.fn(async (a: unknown) => (st.statuses.push(a), {})),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const b: Record<string, unknown> = {};
    b.from = () => b;
    b.select = () => b;
    b.eq = () => b;
    b.maybeSingle = async () => ({ data: st.row, error: null });
    return b;
  },
}));
vi.mock("@/lib/telephony/telnyx", async (orig) => {
  const real = await orig<typeof import("@/lib/telephony/telnyx")>();
  const rec = (fn: string) => async (...args: unknown[]) => {
    st.telnyx.push({ fn, args });
    if (st.telnyxFail) throw new Error("Telnyx /telephony_credentials 422");
    if (st.tokenFail && fn === "credentialToken") throw new Error("Telnyx /telephony_credentials/cred1 500");
    return fn === "createCredential" ? { id: "cred1", sipUsername: "gencredAbc" } : fn === "credentialToken" ? "JWT" : undefined;
  };
  return { ...real, telnyxApi: () => ({ createCredential: rec("createCredential"), credentialToken: rec("credentialToken"), deleteCredential: rec("deleteCredential"), deleteCallCredentials: rec("deleteCallCredentials"), dialRep: rec("dialRep"), transfer: rec("transfer") }) };
});
import { GET as status, POST as start } from "../route";
import { POST as ring } from "../ring/route";
import { decodeDialState } from "@/lib/telephony/telnyx";

const ENV = {
  TELNYX_API_KEY: "KEY",
  TELNYX_CALL_CONTROL_APP_ID: "app",
  TELNYX_CREDENTIAL_CONNECTION_ID: "cc",
  TELNYX_PUBLIC_KEY: "pub",
  TELNYX_FROM_NUMBER: "+15550001111",
  TELNYX_COMPANY_IDS: "co1",
};
const req = (body: unknown) => new Request("http://t/x", { method: "POST", body: JSON.stringify(body) }) as never;
beforeEach(() => {
  Object.assign(process.env, ENV);
  st.ctx = { userId: "rep1", companyId: "co1" };
  st.created = [];
  st.statuses = [];
  st.telnyx = [];
  st.telnyxFail = false;
  st.tokenFail = false;
  st.row = { id: CALL, agent_id: "rep1", context: "phone", status: "active" };
  st.counts = { minute: 0, day: 0 };
  st.countOps = [];
  st.claims = new Set();
  st.claimCode = "";
});

describe("start a call", () => {
  it("makes the rep's phone call and a one-call login, and hands back a ticket", async () => {
    const r = await start(req({ to: "+1 (555) 000-2222", clientLabel: "Pat" }));
    expect(r.status).toBe(200);
    const j = (await r.json()) as { sessionId: string; loginToken: string; ticket: string };
    expect(j).toMatchObject({ sessionId: CALL, loginToken: "JWT" });
    expect(st.created).toEqual([{ companyId: "co1", agentId: "rep1", context: "phone", clientLabel: "Pat" }]);
    expect(st.telnyx[0]).toMatchObject({ fn: "createCredential", args: ["cc", CALL, expect.any(String)] });
  });
  it("says it isn't set up without naming the settings, and refuses a company not switched on", async () => {
    delete process.env.TELNYX_COMPANY_IDS;
    const r = await start(req({ to: "+15550002222" }));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "Calling from EloState isn't set up yet." });
    process.env.TELNYX_COMPANY_IDS = "other";
    expect((await start(req({ to: "+15550002222" }))).status).toBe(403);
    expect(st.created).toEqual([]);
  });
  it("refuses a number without its country code, and a signed-out caller", async () => {
    expect((await start(req({ to: "5550002222" }))).status).toBe(400);
    st.ctx = null;
    expect((await start(req({ to: "+15550002222" }))).status).toBe(401);
    expect(st.created).toEqual([]);
  });
  it("holds a person to 5 phone calls a minute and 300 a day, counted from their own calls in this company", async () => {
    st.counts = { minute: 5, day: 5 };
    expect((await start(req({ to: "+15550002222" }))).status).toBe(429);
    st.counts = { minute: 0, day: 300 };
    const r = await start(req({ to: "+15550002222" }));
    expect(r.status).toBe(429);
    expect(((await r.json()) as { error: string }).error).toContain("300 phone calls today");
    expect(st.created).toEqual([]);
    expect(st.countOps[0]).toEqual(expect.arrayContaining([["eq", "company_id", "co1"], ["eq", "agent_id", "rep1"], ["eq", "context", "phone"]]));
    st.counts = { minute: 4, day: 299 };
    expect((await start(req({ to: "+15550002222" }))).status).toBe(200);
  });
  it("when Telnyx refuses the login, the call ends instead of sitting active", async () => {
    st.telnyxFail = true;
    expect((await start(req({ to: "+15550002222" }))).status).toBe(502);
    expect(st.statuses).toEqual([{ sessionId: CALL, status: "ended", actorId: "rep1" }]);
    // No login was made, so there is none to remove.
    expect(st.telnyx.some((t) => t.fn === "deleteCredential")).toBe(false);
  });
  it("a login made for a call that then fails is removed, not left to expire", async () => {
    st.tokenFail = true;
    expect((await start(req({ to: "+15550002222" }))).status).toBe(502);
    expect(st.telnyx.filter((t) => t.fn === "deleteCredential")).toEqual([{ fn: "deleteCredential", args: ["cred1"] }]);
    expect(st.statuses).toEqual([{ sessionId: CALL, status: "ended", actorId: "rep1" }]);
  });
});

describe("is the dialer on", () => {
  const on = async () => ((await (await status(new Request("http://t/x") as never)).json()) as { enabled: boolean }).enabled;
  it("yes only when every value is set and the company is listed, never naming what is missing", async () => {
    expect(await on()).toBe(true);
    process.env.TELNYX_COMPANY_IDS = "other";
    expect(await on()).toBe(false);
    process.env.TELNYX_COMPANY_IDS = "co1";
    delete process.env.TELNYX_API_KEY;
    const r = await status(new Request("http://t/x") as never);
    expect(await r.json()).toEqual({ enabled: false });
    st.ctx = null;
    expect((await status(new Request("http://t/x") as never)).status).toBe(401);
  });
});

describe("ring", () => {
  const ticket = async () => ((await (await start(req({ to: "+15550002222" }))).json()) as { ticket: string }).ticket;
  it("rings the rep's own login, recording from answer, with the customer's number in the call's state", async () => {
    const t = await ticket();
    st.telnyx = [];
    const r = await ring(req({ ticket: t }));
    expect(r.status).toBe(200);
    const dial = st.telnyx[0]!;
    expect(dial.fn).toBe("dialRep");
    const a = dial.args[0] as { appId: string; sipUsername: string; from: string; clientState: string };
    expect(a).toMatchObject({ appId: "app", sipUsername: "gencredAbc", from: "+15550001111" });
    expect(decodeDialState(a.clientState)).toEqual({ sessionId: CALL, to: "+15550002222" });
  });
  it("refuses a forged ticket, another rep, and a call that already ended", async () => {
    expect((await ring(req({ ticket: "x.y" }))).status).toBe(400);
    const t = await ticket();
    st.telnyx = [];
    st.row = { id: CALL, agent_id: "someone-else", context: "phone", status: "active" };
    expect((await ring(req({ ticket: t }))).status).toBe(403);
    st.row = { id: CALL, agent_id: "rep1", context: "phone", status: "ended" };
    expect((await ring(req({ ticket: t }))).status).toBe(403);
    expect(st.telnyx).toEqual([]);
  });
  it("rings once: the same ticket sent again is refused, with no second leg", async () => {
    const t = await ticket();
    st.telnyx = [];
    expect((await ring(req({ ticket: t }))).status).toBe(200);
    const again = await ring(req({ ticket: t }));
    expect(again.status).toBe(409);
    expect(st.telnyx.filter((x) => x.fn === "dialRep")).toHaveLength(1);
  });
  it("before 0554 is applied it still rings; any other claim failure refuses to ring", async () => {
    const t = await ticket();
    st.telnyx = [];
    st.claimCode = "42P01";
    expect((await ring(req({ ticket: t }))).status).toBe(200);
    st.claimCode = "XX000";
    expect((await ring(req({ ticket: t }))).status).toBe(500);
    expect(st.telnyx.filter((x) => x.fn === "dialRep")).toHaveLength(1);
  });
  it("when Telnyx refuses to ring, the call's one-call login is removed and the rep is told to press Call again", async () => {
    const t = await ticket();
    st.telnyx = [];
    st.telnyxFail = true;
    const r = await ring(req({ ticket: t }));
    expect(r.status).toBe(502);
    expect(((await r.json()) as { error: string }).error).toContain("Press Call again");
    expect(st.telnyx.map((x) => x.fn)).toEqual(["dialRep", "deleteCallCredentials"]);
    expect(st.telnyx[1]?.args).toEqual([CALL]);
  });
});
