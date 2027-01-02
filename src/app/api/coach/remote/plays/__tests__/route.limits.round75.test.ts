import { describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * Cross-exam round 75: every play route's limit is per signed-in person, and runs after sign-in, with the real limiter.
 * A limit named without the person is one bucket for everyone; one by address is one bucket for an office, which
 * signed-out requests could spend. Only sign-in and the manager check are stubbed; every read fails fast (a 500), so a
 * status other than 429 means the limit let it through.
 */
const auth = vi.hoisted(() => ({ ctx: null as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/requireSalesCoachManager", async () =>
  (await import("@/test/salesCoachManagerMock")).salesCoachManagerMock(vi.fn(async () => (auth.ctx ? { userId: auth.ctx.userId, companyId: auth.ctx.companyId } : null))),
);
function failing() {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "is", "order", "range", "limit", "insert", "not", "gte", "lt"]) q[m] = () => q;
  const res = { data: null, error: { message: "down" } };
  q.maybeSingle = async () => res;
  q.single = async () => res;
  q.then = (r: (v: unknown) => unknown) => r(res);
  return q;
}
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => ({ from: failing, rpc: async () => ({ data: null, error: { message: "down" } }) }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: failing }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: failing }) }));
vi.mock("@/lib/schedule/settings", () => ({ getScheduleSettings: vi.fn(async () => ({ timezone: "UTC", workweekStart: 1 })), todayInTz: () => "2027-01-10" }));

import { GET as LIST, POST as LAUNCH } from "../route";
import { GET as COMPARE } from "../compare/route";
import { POST as STOP } from "../[pid]/stop/route";

const PID = "6b000000-0000-4000-8000-000000000001";
const r = (method = "GET") => new NextRequest("http://t/api/coach/remote/plays", { method, headers: { "x-forwarded-for": "203.0.113.9", "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined }) as never;
const routes: Array<[string, number, () => Promise<Response>]> = [
  ["list", 120, () => LIST(r())],
  ["compare", 10, () => COMPARE(r())],
  ["launch", 20, () => LAUNCH(r("POST"))],
  ["stop", 30, () => STOP(r("POST"), { params: Promise.resolve({ pid: PID }) })],
];

describe("play route limits (cross-exam round 75)", () => {
  it.each(routes)("%s: signed-out requests spend no one's allowance; each person has their own", async (_name, max, call) => {
    auth.ctx = null;
    for (let i = 0; i < max + 5; i++) expect((await call()).status).not.toBe(429);
    auth.ctx = { userId: `alice-${_name}`, companyId: "co1" };
    for (let i = 0; i < max; i++) expect((await call()).status).not.toBe(429);
    expect((await call()).status).toBe(429);
    auth.ctx = { userId: `bob-${_name}`, companyId: "co1" };
    expect((await call()).status).not.toBe(429);
  });
});
