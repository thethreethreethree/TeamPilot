import { describe, it, expect, vi } from "vitest";

/**
 * Cross-exam round 70 (commit 94db8f95a). Moving the limits after the sign-in check (per person) removed the only limit
 * a signed-out caller met: until round 69 the per-address limit ran first (90 reads / 20 sends / 60 listens a minute).
 * Now every signed-out request runs resolveApiAuth — a Supabase auth round trip plus a profile read — with no bound, so
 * one address can drive unlimited auth calls at these three routes. live-audio next door still limits by address first.
 * The real rateLimit is used here (not mocked).
 */
const auth = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@/lib/api/resolveApiAuth", () => ({
  resolveApiAuth: vi.fn(async () => {
    auth.calls += 1;
    return null;
  }),
}));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/data/salesCoach", () => ({ getSession: vi.fn() }));

import { GET as tipsGet, POST as tipsPost } from "../route";
import { GET as listensGet } from "../../live-listens/route";

const ctx = { params: Promise.resolve({ id: "s1" }) };
const req = (ip: string) => ({ headers: { get: (k: string) => (k.toLowerCase() === "x-real-ip" ? ip : null) }, json: async () => ({}) }) as never;

describe("cross-exam round 70: a signed-out flood from one address is still limited", () => {
  it.each([
    ["tips read", (ip: string) => tipsGet(req(ip), ctx), "203.0.113.7"],
    ["tips send", (ip: string) => tipsPost(req(ip), ctx), "203.0.113.8"],
    ["listens read", (ip: string) => listensGet(req(ip), ctx), "203.0.113.9"],
  ])("%s: 300 signed-out requests from one address meet a 429 before all reach the sign-in check", async (_n, run, ip) => {
    auth.calls = 0;
    const statuses: number[] = [];
    for (let i = 0; i < 300; i++) statuses.push((await run(ip)).status);
    expect(statuses).toContain(429);
    expect(auth.calls).toBeLessThan(300);
  });
});
