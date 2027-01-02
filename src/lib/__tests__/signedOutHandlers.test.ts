import { describe, it, expect, vi, beforeEach } from "vitest";
import { execSync } from "node:child_process";
import { NextRequest } from "next/server";

/**
 * Every API handler, called signed out with no secret (review 2026-12-17): it must refuse and touch nothing. Reads
 * are included: a signed-out GET that returns data is a leak.
 * The client below records any table, function or storage call. A refusal is any of 400 (the body is checked
 * first), 401, 403, 404, 405, 410 (retired), or 503 (a cron whose secret is not set). The static scan in
 * routeHandlersAuthenticate.test.ts asks whether a check exists; this asks whether it runs before any data call.
 */
vi.mock("@/lib/supabase/config", async (orig) => ({ ...((await orig()) as Record<string, unknown>), supabaseEnabled: true }));
const touched: string[] = [];
const recorder = (path: string): unknown =>
  new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : recorder(`${path}.${String(k)}`)),
    apply: () => {
      touched.push(path);
      return recorder(path);
    },
  });
const client = () => ({
  auth: { getUser: async () => ({ data: { user: null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }) },
  from: (t: string) => (touched.push(`from:${t}`), recorder(t)),
  rpc: (f: string) => (touched.push(`rpc:${f}`), recorder(f)),
  storage: recorder("storage"),
});
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn(async () => client()) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => client()) }));
vi.mock("@/lib/supabase/auth-helpers", async (orig) => ({ ...((await orig()) as Record<string, unknown>), getCurrentCompanyId: vi.fn(async () => null) }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null, noteRateLimitHit: () => {} }));

// Handlers that may answer otherwise, each with its reason. A stale entry fails the last test.
const EXPECTED: Record<string, { status: number; touches?: boolean; why: string }> = {
  "care/conversations POST": { status: 500, touches: true, why: "the public chat widget starts a conversation with no sign-in; the mock insert returns nothing" },
  "care/inbound/email POST": { status: 500, why: "no webhook secret set: fails loudly and accepts nothing" },
  "me/identity GET": { status: 200, why: "answers userId null, so the page knows it is signed out" },
  "me/landing GET": { status: 200, why: "answers the default landing path, nothing about anyone" },
  "me/theme GET": { status: 200, why: "answers no saved choice and reads nothing; asked on every page, the sign-in pages included (supervisor 2026-12-21)" },
  "team/accept GET": { status: 200, why: "with no invite code it answers without reading anything" },
};

const files = execSync("git ls-files 'src/app/api/**/route.ts'", { encoding: "utf8" }).trim().split("\n");
const ID = "66666666-6666-4666-8666-666666666666";
const REFUSED = new Set([400, 401, 403, 404, 405, 410, 503]);
const seen = new Set<string>();

beforeEach(() => {
  touched.length = 0;
});

describe("every API handler refuses a signed-out caller before touching data", () => {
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
      const allowed = EXPECTED[key];
      if (allowed) {
        seen.add(key);
        expect({ key, status: res.status }).toEqual({ key, status: allowed.status });
        if (!allowed.touches) expect({ key, touched }).toEqual({ key, touched: [] });
        continue;
      }
      expect({ key, refused: REFUSED.has(res.status), status: res.status }).toEqual({ key, refused: true, status: res.status });
      expect({ key, touched }).toEqual({ key, touched: [] });
    }
  });

  it("every listed exception still exists", () => {
    expect(Object.keys(EXPECTED).filter((k) => !seen.has(k))).toEqual([]);
  });
});
