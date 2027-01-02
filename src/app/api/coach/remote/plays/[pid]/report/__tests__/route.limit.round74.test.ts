import { describe, it, expect, vi } from "vitest";

/**
 * Supervisor round 74: the report's limit is per signed-in person. Before, the limit ran before sign-in on one bucket
 * named without the user, so 20 signed-out requests locked every other person on the server out for a minute.
 * The real limiter; only sign-in is stubbed. A malformed play id answers 404 after the limit, with no read.
 */
const auth = vi.hoisted(() => ({ ctx: null as { userId: string; companyId: string } | null }));
vi.mock("@/lib/api/resolveApiAuth", () => ({ resolveApiAuth: vi.fn(async () => auth.ctx) }));
vi.mock("@/lib/api/callerScopedDb", () => ({ callerScopedDb: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { GET } from "../route";

const get = () => GET(new Request("http://t/api/coach/remote/plays/nope/report", { headers: { "x-forwarded-for": "203.0.113.7" } }) as never, { params: Promise.resolve({ pid: "nope" }) });

describe("play report limit (supervisor round 74)", () => {
  it("signed-out requests use no one's allowance; each person has their own", async () => {
    auth.ctx = null;
    for (let i = 0; i < 25; i++) expect((await get()).status).toBe(401);
    auth.ctx = { userId: "alice", companyId: "co1" };
    for (let i = 0; i < 20; i++) expect((await get()).status).toBe(404);
    expect((await get()).status).toBe(429);
    auth.ctx = { userId: "bob", companyId: "co2" };
    expect((await get()).status).toBe(404);
  });
});
