import { describe, it, expect, vi, beforeEach } from "vitest";
import { execSync } from "node:child_process";
import { NextRequest } from "next/server";

/**
 * Every API handler, called by a signed-in account with no profile and no company (review 2026-12-17): it may read,
 * and it may call a finance function (those check role and company in the database, pinned by the SQL harness),
 * but it must not insert, update, upsert or delete a table, or write to storage. Every read in the client below
 * finds nothing, as it would for such an account. Complements signedOutHandlers.test.ts.
 */
vi.mock("@/lib/supabase/config", async (orig) => ({ ...((await orig()) as Record<string, unknown>), supabaseEnabled: true }));
const touched: string[] = [];
const recorder = (path: string): unknown =>
  new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? (res: (v: unknown) => void) => res({ data: null, error: null, count: 0 }) : recorder(`${path}.${String(k)}`)),
    apply: () => {
      touched.push(path);
      return recorder(path);
    },
  });
const client = () => ({
  auth: { getUser: async () => ({ data: { user: { id: "77777777-7777-4777-8777-777777777777", email: "nobody@example.com" } }, error: null }), mfa: recorder("mfa"), getSession: async () => ({ data: { session: null }, error: null }) },
  from: (t: string) => (touched.push(`from:${t}`), recorder(t)),
  rpc: (f: string) => (touched.push(`rpc:${f}`), recorder(f)),
  storage: recorder("storage"),
});
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));
vi.mock("@/lib/supabase/auth-helpers", async (orig) => ({ ...((await orig()) as Record<string, unknown>), getCurrentCompanyId: vi.fn(async () => null) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null, noteRateLimitHit: () => {} }));

// Handlers that may answer otherwise, each with its reason. A stale entry fails the last test.
const EXPECTED: Record<string, string> = {
  "care/conversations POST": "the public chat widget starts a conversation with no sign-in",
  "finance/ar/dunning DELETE": "the delete is scoped by row security, and zero rows answers 403 nothing changed",
};
const WRITE = /\.(insert|update|upsert|delete)$|^storage\.(.*\.)?(upload|remove|move|copy)$/;

const files = execSync("git ls-files 'src/app/api/**/route.ts'", { encoding: "utf8" }).trim().split("\n");
const ID = "66666666-6666-4666-8666-666666666666";
const seen = new Set<string>();

beforeEach(() => {
  touched.length = 0;
});

describe("no API handler writes for a signed-in account with no company", () => {
  it("finds the routes", () => {
    expect(files.length).toBeGreaterThan(400);
  });

  it.each(files)("%s", async (f) => {
    const mod = (await import(/* @vite-ignore */ "@/" + f.replace(/^src\//, "").replace(/\.ts$/, ""))) as Record<string, unknown>;
    const route = f.replace(/^src\/app\/api\//, "").replace(/\/route\.ts$/, "");
    for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const h = mod[m] as ((r: NextRequest, c: unknown) => Promise<Response>) | undefined;
      if (!h) continue;
      const key = `${route} ${m}`;
      touched.length = 0;
      const req = new NextRequest(`http://localhost/api/${route}?id=${ID}`, m === "GET" ? { method: m } : { method: m, headers: { "content-type": "application/json" }, body: JSON.stringify({}) });
      const params = Promise.resolve({ id: ID, itemId: ID, contactId: ID, sessionId: ID, token: ID, slug: ID });
      const res = await h(req, { params });
      const writes = touched.filter((t) => WRITE.test(t));
      if (EXPECTED[key]) {
        seen.add(key);
        continue;
      }
      expect({ key, status: res.status, writes }).toEqual({ key, status: res.status, writes: [] });
    }
  });

  it("every listed exception still exists", () => {
    expect(Object.keys(EXPECTED).filter((k) => !seen.has(k))).toEqual([]);
  });
});
