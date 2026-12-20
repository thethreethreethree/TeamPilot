import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Ending a phone call removes its one-call dialer login (supervisor 2026-12-21). The recording webhook did this, but a
 * call that ended without a recording never got that webhook, so its login stayed usable until it expired.
 */
const st = vi.hoisted(() => ({
  after: [] as Array<() => unknown>,
  deleted: [] as string[],
  deleteFails: false,
  cfgOk: true,
  session: { id: "s1", agentId: "rep", companyId: "co1", status: "active", context: "phone", audioAssetUrl: null } as Record<string, unknown>,
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => st.after.push(fn) }));
vi.mock("@/lib/telephony/telnyx", () => ({
  telnyxConfig: () => (st.cfgOk ? { ok: true, config: { apiKey: "k", companyIds: ["co1"] } } : { ok: false }),
  telnyxApi: () => ({
    deleteCallCredentials: async (id: string) => {
      if (st.deleteFails) throw new Error("telnyx down");
      st.deleted.push(id);
      return 1;
    },
  }),
}));
const scoped = { auth: { getUser: async () => ({ data: { user: { id: "rep" } } }) } };
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => scoped }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(async () => st.session),
  renameSession: vi.fn(),
  setSessionStatus: vi.fn(async ({ status }: { status: string }) => ({ ...st.session, status })),
  getSessionTranscript: vi.fn(),
}));

import { PATCH } from "../route";

const end = (status = "ended") => PATCH({ json: async () => ({ status }) } as never, { params: Promise.resolve({ id: "s1" }) });
const runAfter = async () => { for (const fn of st.after.splice(0)) await fn(); };

beforeEach(() => {
  st.after = [];
  st.deleted = [];
  st.deleteFails = false;
  st.cfgOk = true;
  st.session = { id: "s1", agentId: "rep", companyId: "co1", status: "active", context: "phone", audioAssetUrl: null };
});

describe("PATCH ended on a phone call", () => {
  it("removes the call's dialer login", async () => {
    expect((await end()).status).toBe(200);
    await runAfter();
    expect(st.deleted).toEqual(["s1"]);
  });
  it("a door or video call, a review, or a call already ended leaves logins alone", async () => {
    st.session = { ...st.session, context: "in_person" };
    await end();
    st.session = { ...st.session, context: "phone", status: "ended" };
    await end("reviewed");
    await end("ended");
    await runAfter();
    expect(st.deleted).toEqual([]);
  });
  it("a failed removal is logged and the call still ends", async () => {
    st.deleteFails = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await end()).status).toBe(200);
    await runAfter();
    expect(err.mock.calls.some((c) => String(c[0]).includes("removing the login for call s1"))).toBe(true);
    err.mockRestore();
  });
  it("an imported recording, or a company without the dialer, asks Telnyx nothing (supervisor 2026-12-21)", async () => {
    st.session = { ...st.session, audioAssetUrl: "assets/co1/rec.mp3" };
    await end();
    st.session = { ...st.session, audioAssetUrl: null, companyId: "co2" };
    await end();
    await runAfter();
    expect(st.deleted).toEqual([]);
  });
  it("without Telnyx set up nothing is attempted", async () => {
    st.cfgOk = false;
    await end();
    await runAfter();
    expect(st.deleted).toEqual([]);
  });
});
