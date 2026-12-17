import { describe, it, expect, vi, beforeEach } from "vitest";
import { execSync } from "node:child_process";

/**
 * Every finance write handler, signed out (review 2026-12-17): it must answer 401 and touch nothing. The ledger's
 * row security would refuse the write anyway, but as a confusing "nothing changed"; this pins that each handler
 * asks who is calling first. The client below records any table, function or storage call.
 */
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
const touched: string[] = [];
const recorder = (path: string): unknown =>
  new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : recorder(`${path}.${String(k)}`)),
    apply: () => {
      touched.push(path);
      return recorder(path);
    },
  });
const client = () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) }, from: (t: string) => (touched.push(`from:${t}`), recorder(t)), rpc: (f: string) => (touched.push(`rpc:${f}`), recorder(f)), storage: recorder("storage") });
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));
vi.mock("@/lib/supabase/auth-helpers", async (orig) => ({ ...((await orig()) as Record<string, unknown>), getCurrentCompanyId: vi.fn(async () => null) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));

const files = execSync("git ls-files 'src/app/api/finance/**/route.ts'", { encoding: "utf8" }).trim().split("\n");
const ID = "55555555-5555-4555-8555-555555555555";

beforeEach(() => {
  touched.length = 0;
});

describe("finance writes refuse a signed-out caller", () => {
  it("finds the finance routes", () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it.each(files)("%s", async (f) => {
    const mod = (await import(/* @vite-ignore */ "@/" + f.replace(/^src\//, "").replace(/\.ts$/, ""))) as Record<string, unknown>;
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
      const h = mod[m] as ((r: Request, c: unknown) => Promise<Response>) | undefined;
      if (!h) continue;
      touched.length = 0;
      const url = `http://x/api/finance?id=${ID}`;
      const res = await h(new Request(url, { method: m, headers: { "content-type": "application/json" }, body: JSON.stringify({}) }), { params: Promise.resolve({ id: ID }) });
      expect({ handler: `${f} ${m}`, status: res.status }).toEqual({ handler: `${f} ${m}`, status: 401 });
      expect({ handler: `${f} ${m}`, touched }).toEqual({ handler: `${f} ${m}`, touched: [] });
    }
  });
});
