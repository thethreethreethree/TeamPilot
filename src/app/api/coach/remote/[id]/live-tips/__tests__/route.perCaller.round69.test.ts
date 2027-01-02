import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextResponse } from "next/server";

/**
 * Supervisor round 69: the live tips and live listens limits count per signed-in person, not per address, so an office
 * sharing one address no longer sees "Couldn't check" lines caused by a colleague. The sign-in check runs first, so a
 * signed-out request never uses up a person's count.
 */
const lim = vi.hoisted(() => ({ calls: [] as Array<{ id: string; perCaller?: boolean; max: number }> }));
vi.mock("@/lib/api/rateLimit", () => ({
  rateLimit: (_req: unknown, a: { id: string; perCaller?: boolean; max: number }) => {
    lim.calls.push(a);
    return a.perCaller ? NextResponse.json({ error: "busy" }, { status: 429 }) : null;
  },
  noteRateLimitHit: () => {},
}));
const auth = vi.hoisted(() => ({ ctx: { userId: "mgr1", companyId: "co1" } as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));

import { GET as tipsGet, POST as tipsPost } from "../route";
import { GET as listensGet } from "../../live-listens/route";

const ctx = { params: Promise.resolve({ id: "s1" }) };
const req = () => ({ headers: { get: () => null }, json: async () => ({}) }) as never;

beforeEach(() => {
  lim.calls = [];
  auth.ctx = { userId: "mgr1", companyId: "co1" };
});

describe("supervisor round 69: live tips and listens are limited per person", () => {
  it.each([
    ["tips read", () => tipsGet(req(), ctx), "remote-live-tips-read:mgr1"],
    ["tips send", () => tipsPost(req(), ctx), "remote-live-tips-send:mgr1"],
    ["listens read", () => listensGet(req(), ctx), "remote-live-listens:mgr1"],
  ])("%s counts for the signed-in person", async (_n, run, id) => {
    const res = await run();
    expect(res.status).toBe(429);
    expect(lim.calls.filter((c) => c.perCaller)).toEqual([expect.objectContaining({ id, perCaller: true })]);
  });

  it.each([
    ["tips read", () => tipsGet(req(), ctx)],
    ["tips send", () => tipsPost(req(), ctx)],
    ["listens read", () => listensGet(req(), ctx)],
  ])("%s signed out: 401 and nobody's count is used", async (_n, run) => {
    auth.ctx = null;
    const res = await run();
    expect(res.status).toBe(401);
    expect(lim.calls.filter((c) => c.perCaller)).toEqual([]);
  });
});
