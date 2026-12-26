import { describe, it, expect, vi, beforeEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Review round 48: requireSalesCoachManager answered null for both "not signed in" and "not a manager", and the routes
 * turned null into 403 "Managers only.", so a signed-out manager was told something untrue and Try again could never
 * work (live: POST /api/coach/sales-session/pitch-recordings/comment signed out → 403). salesCoachManagerOrRefusal
 * returns the refusal ready to send: 401 "Not authenticated." when signed out, 403 with the route's sentence when signed
 * in and not a manager. Driven through real routes with the real helper; only the session, the profile read and the
 * rate limit are faked.
 */
vi.mock("@/lib/supabase/auth-helpers", () => ({
  getCurrentAuthContext: vi.fn(),
  AuthReadError: class AuthReadError extends Error {},
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
// Signed out on every path a route may ask (review round 49): no cookie session, and a server client with no user.
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({ auth: { getUser: async () => ({ data: { user: null }, error: null }) } })),
}));

import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { salesCoachManagerOrRefusal, salesCoachManagerVerdict, requireSalesCoachManager, MANAGERS_ONLY } from "../requireSalesCoachManager";
import { POST as commentPOST } from "@/app/api/coach/sales-session/pitch-recordings/comment/route";
import { GET as assignableRepsGET } from "@/app/api/coach/remote/assignable-reps/route";
import { GET as coachingImpactGET } from "@/app/api/coach/remote/coaching-impact/route";
import { POST as agentDraftPOST } from "@/app/api/coach/remote/agents/draft/route";
import { GET as assessmentDashboardGET } from "@/app/api/coach/sales-session/coach-assessment/dashboard/route";

const signedIn = (role: string) => ({ userId: "u1", companyId: "c1", role, isAdmin: false });
function profileRole(salesCoachRole: string | null) {
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: () => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: { sales_coach_role: salesCoachRole }, error: null });
      return b;
    },
  });
}
const setAuth = (v: unknown) => (getCurrentAuthContext as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(v);

const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never;
const get = (url: string) => new Request(`http://localhost${url}`) as never;

const ROUTES: Array<{ name: string; call: () => Promise<Response>; notManager: string }> = [
  {
    name: "POST pitch-recordings/comment",
    call: () => commentPOST(post("/api/coach/sales-session/pitch-recordings/comment", { callId: "11111111-1111-4111-8111-111111111111", body: "Nice open", atMs: 1000 })),
    notManager: MANAGERS_ONLY,
  },
  { name: "GET remote/assignable-reps", call: () => assignableRepsGET(get("/api/coach/remote/assignable-reps")), notManager: MANAGERS_ONLY },
  { name: "GET remote/coaching-impact", call: () => coachingImpactGET(get("/api/coach/remote/coaching-impact")), notManager: MANAGERS_ONLY },
  {
    name: "POST remote/agents/draft",
    call: () => agentDraftPOST(post("/api/coach/remote/agents/draft", { description: "Flag calls that skip pricing" })),
    notManager: "Only a manager or admin can make agents.",
  },
  {
    name: "GET coach-assessment/dashboard",
    call: () => assessmentDashboardGET(get("/api/coach/sales-session/coach-assessment/dashboard") as never),
    notManager: MANAGERS_ONLY,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  profileRole(null);
});

describe("a manager-only route: signed out is 401, signed in and not a manager is 403", () => {
  it.each(ROUTES)("$name signed out answers 401 Not authenticated.", async ({ call }) => {
    setAuth(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Not authenticated." });
  });

  it.each(ROUTES)("$name signed in as a rep answers 403 with its own sentence", async ({ call, notManager }) => {
    setAuth(signedIn("member"));
    profileRole("member");
    const res = await call();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: notManager });
  });
});

describe("salesCoachManagerOrRefusal and the verdict it consumes", () => {
  it("a manager is handed back, not a response", async () => {
    setAuth(signedIn("member"));
    profileRole("admin");
    expect(await salesCoachManagerOrRefusal(new Request("http://localhost/x"))).toEqual({ userId: "u1", companyId: "c1" });
    expect(await salesCoachManagerVerdict(new Request("http://localhost/x"))).toEqual({ kind: "manager", manager: { userId: "u1", companyId: "c1" } });
  });

  it("the verdict names which refusal, and requireSalesCoachManager stays null for both", async () => {
    setAuth(null);
    expect(await salesCoachManagerVerdict(new Request("http://localhost/x"))).toEqual({ kind: "signedOut" });
    expect(await requireSalesCoachManager(new Request("http://localhost/x"))).toBeNull();
    setAuth(signedIn("member"));
    profileRole("member");
    expect(await salesCoachManagerVerdict(new Request("http://localhost/x"))).toEqual({ kind: "notManager" });
    expect(await requireSalesCoachManager(new Request("http://localhost/x"))).toBeNull();
  });

  it("signed out never reads the profile", async () => {
    setAuth(null);
    await salesCoachManagerOrRefusal(new Request("http://localhost/x"));
    expect(createAdminClient).not.toHaveBeenCalled();
  });
});

/**
 * Every route, not a sample (review round 49). Five routes were driven above, and a route put back on
 * requireSalesCoachManager with its own 403 (assignments' POST) still passed. So every route file that uses the
 * manager helpers is read from disk, and every handler it exports is called signed out: each must answer 401
 * "Not authenticated.", never "Managers only." or another refusal that sign-in cannot fix.
 */
const API = path.resolve(__dirname, "../../../app/api");
const HANDLER = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(|export\s+const\s+(GET|POST|PUT|PATCH|DELETE)\s*=/g;
function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "__tests__" ? [] : routeFiles(p);
    return e.name === "route.ts" ? [p] : [];
  });
}
const MANAGER_ROUTES = routeFiles(API)
  .map((f) => ({ f, src: readFileSync(f, "utf8") }))
  .filter(({ src }) => /\bsalesCoachManagerOrRefusal\(/.test(src))
  .flatMap(({ f, src }) => {
    const rel = path.relative(API, path.dirname(f)).split(path.sep).join("/");
    return [...new Set([...src.matchAll(HANDLER)].map((m) => (m[1] ?? m[2])!))].map((method) => ({ name: `${method} ${rel}`, file: f, rel, method }));
  });

// The routes that check the body's shape before the caller (a bad body is a 400 to anyone): a well-formed one, so the
// signed-out caller reaches the sign-in check.
const BODIES: Record<string, unknown> = {
  "POST coach/sales-session/pitch-score/disputes": { pitchId: "11111111-1111-4111-8111-111111111111", note: "Agreed, it was a hit." },
  "POST coach/sales-session/pitch-score/override": {
    pitchId: "11111111-1111-4111-8111-111111111111",
    itemType: "element",
    itemId: "introduction",
    newValue: "hit",
    reason: "Heard it at 0:40.",
  },
};

describe("every route that uses salesCoachManagerOrRefusal: each handler signed out is 401 (review round 49)", () => {
  it("finds the routes, assignments' POST among them", () => {
    expect(MANAGER_ROUTES.length).toBeGreaterThan(40);
    expect(MANAGER_ROUTES.map((r) => r.name)).toContain("POST coach/remote/assignments");
  });

  it.each(MANAGER_ROUTES)("$name signed out answers 401 Not authenticated.", async ({ file, rel, method }) => {
    setAuth(null);
    const mod = (await import(/* @vite-ignore */ file)) as Record<string, (req: unknown, ctx: unknown) => Promise<Response>>;
    const UUID = "11111111-1111-4111-8111-111111111111";
    // Every dynamic segment of the path a well-formed id, so a route that checks its ids first still reaches auth.
    const params: Record<string, string> = {};
    for (const m of rel.matchAll(/\[(\w+)\]/g)) params[m[1]!] = UUID;
    const url = `http://localhost/api/${rel.replace(/\[(\w+)\]/g, UUID)}`;
    const init: { method?: string; headers?: Record<string, string>; body?: string } = method === "GET" ? {} : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(BODIES[`${method} ${rel}`] ?? {}) };
    const { NextRequest } = await import("next/server");
    const res = await mod[method]!(new NextRequest(url, init), { params: Promise.resolve(params) });
    expect({ status: res.status, body: await res.json() }).toEqual({ status: 401, body: { error: "Not authenticated." } });
  });
});
