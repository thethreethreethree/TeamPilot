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
  row: null as Record<string, unknown> | null,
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
    return fn === "createCredential" ? { id: "cred1", sipUsername: "gencredAbc" } : fn === "credentialToken" ? "JWT" : undefined;
  };
  return { ...real, telnyxApi: () => ({ createCredential: rec("createCredential"), credentialToken: rec("credentialToken"), dialRep: rec("dialRep"), transfer: rec("transfer") }) };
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
  st.row = { id: CALL, agent_id: "rep1", context: "phone", status: "active" };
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
  it("says what isn't set up, and refuses a company not switched on", async () => {
    delete process.env.TELNYX_COMPANY_IDS;
    const r = await start(req({ to: "+15550002222" }));
    expect(r.status).toBe(503);
    expect(((await r.json()) as { missing: string[] }).missing).toEqual(["TELNYX_COMPANY_IDS"]);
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
  it("when Telnyx refuses the login, the call ends instead of sitting active", async () => {
    st.telnyxFail = true;
    expect((await start(req({ to: "+15550002222" }))).status).toBe(502);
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
});
