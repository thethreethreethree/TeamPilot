import { describe, it, expect, vi, afterEach } from "vitest";

/** The seed route writes mock fixtures; in production it must refuse before touching the database (§3.4). */
const createClient = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: () => createClient() }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));

import { POST } from "../route";

afterEach(() => vi.unstubAllEnvs());

describe("POST /api/seed", () => {
  it("refuses in production without the explicit override, before any database call", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EXECOS_ALLOW_SEED", "");
    const res = await POST();
    expect(res.status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
  });
  it("an override that is not exactly true still refuses", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EXECOS_ALLOW_SEED", "1");
    expect((await POST()).status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
  });
});
