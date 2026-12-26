import { describe, it, expect, vi, beforeEach } from "vitest";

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
