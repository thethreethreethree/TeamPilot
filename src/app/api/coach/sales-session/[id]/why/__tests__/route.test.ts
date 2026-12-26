import { describe, it, expect, vi, beforeEach } from "vitest";
// The run claim (sweep 2026-12-26), held in memory: a key held by a run still going answers 409 `building`.
const claim = vi.hoisted(() => ({ held: new Set<string>(), keys: [] as string[] }));
vi.mock("@/lib/api/aiRunClaim", async () => {
  const { NextResponse } = await import("next/server");
  return {
    withAiRunClaim: async (a: { key: string }, run: (c: string) => Promise<unknown>) => {
      claim.keys.push(a.key);
      if (claim.held.has(a.key)) return NextResponse.json({ error: "This is still being worked on. Check again in a minute.", building: true }, { status: 409 });
      claim.held.add(a.key);
      try {
        return await run("won");
      } finally {
        claim.held.delete(a.key);
      }
    },
  };
});

/**
 * POST /api/coach/sales-session/[id]/why — records the rep's own "why" hypothesis onto the immutable (append-only) event
 * chain, then the System's read built on it. Previously untested. Two boundaries here are DISTINCT from the
 * rest of the surface: (1) REP-ONLY — even a manager who can SEE the session may NOT submit a why (it would
 * subvert the rep-first mechanism), stricter than the usual manager-can-act gate; (2) OUTCOME-FIRST — no why
 * before the call's outcome is recorded (no consequence, nothing to explain). A regression on either would let
 * a bogus hypothesis onto the append-only chain. rateLimit is mocked; the LLM (generateSessionWhy) is mocked.
 */
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: vi.fn(async () => "co1") }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(),
  getSessionTranscript: vi.fn(async () => []),
}));
vi.mock("@/lib/coach/v5/salesWhy", () => ({ generateSessionWhy: vi.fn(async () => ({ hasSignal: false })) }));

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentCompanyId } from "@/lib/supabase/auth-helpers";
import { getSession } from "@/lib/data/salesCoach";
import { POST, GET } from "../route";
import { generateSessionWhy } from "@/lib/coach/v5/salesWhy";

const setAuth = (userId: string | null) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
  });

const inserts: unknown[] = [];
// Why events already on the call, newest first (the POST reads them before appending, review 2026-12-15).
let stored: { kind: string; payload: Record<string, unknown>; created_at: string }[] = [];
const mockAdmin = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: () => ({
      insert: async (row: unknown) => {
        inserts.push(row);
        return { error: null };
      },
      select: () => ({ eq: () => ({ in: () => ({ order: async () => ({ data: stored, error: null }) }) }) }),
    }),
  });

const ctx = { params: Promise.resolve({ id: "sess1" }) };
const req = (body: unknown) => ({ json: async () => body }) as unknown as Parameters<typeof POST>[0];
const HYP = "The person I pitched wasn't the decision maker.";

beforeEach(() => {
  vi.clearAllMocks();
  inserts.length = 0;
  stored = [];
  mockAdmin();
  (getCurrentCompanyId as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("co1");
  // Default: an accessible session owned by rep1, with an outcome recorded.
  (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    agentId: "rep1", outcome: "no_sale", clientLabel: "Acme", context: "in_person", sessionKind: "sales",
  });
});

describe("POST /why — rep-only + outcome-first", () => {
  it("401 unauthenticated", async () => {
    setAuth(null);
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(401);
  });

  it("404 when the session isn't accessible", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(404);
    expect(inserts).toHaveLength(0);
  });

  it("403 for a NON-owner — even a manager who can see it can't submit the rep's why", async () => {
    setAuth("boss"); // not the session's agent (rep1)
    const res = await POST(req({ hypothesis: HYP }), ctx);
    expect(res.status).toBe(403);
    expect(inserts).toHaveLength(0); // nothing written to the chain
  });

  it("400 when no outcome is recorded yet (outcome-first sequencing)", async () => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      agentId: "rep1", outcome: null, clientLabel: "Acme", context: "in_person", sessionKind: "sales",
    });
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(400);
    expect(inserts).toHaveLength(0);
  });

  it("200 for the owning rep with an outcome — appends the rep's hypothesis to the chain", async () => {
    setAuth("rep1");
    const res = await POST(req({ hypothesis: HYP }), ctx);
    expect(res.status).toBe(200);
    expect(inserts).toHaveLength(1); // the rep hypothesis (system why has no signal → not stored)
    expect(inserts[0]).toMatchObject({ actor: "rep1", payload: { hypothesis: HYP, outcome: "no_sale" } });
  });

  it("a retry with the read already recorded for this outcome does not append it again (review 2026-12-15)", async () => {
    setAuth("rep1");
    stored = [{ kind: "coach.session_why_recorded", payload: { hypothesis: HYP, outcome: "no_sale" }, created_at: "2026-12-15T00:00:00Z" }];
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(200);
    expect(inserts).toHaveLength(0);
  });

  it("the same words after the outcome changed are a new read for the new outcome", async () => {
    setAuth("rep1");
    stored = [{ kind: "coach.session_why_recorded", payload: { hypothesis: HYP, outcome: "sold" }, created_at: "2026-12-15T00:00:00Z" }];
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(200);
    expect(inserts).toHaveLength(1);
  });
});

/**
 * GET /why — owner-or-manager read gate. readLatestWhy reads the rep's private why via the ADMIN
 * (RLS-bypassing) client, so the handler must enforce ownership in app code. Before this gate, any
 * company member (incl. a peer rep) could read another rep's why — more permissive than every sibling
 * Sessions read (/list restricts non-managers to their own agent_id). Mirror the subsystem: owner always;
 * otherwise only a manager (isSalesCoachManager). 404 for an unauthorized peer (no existence leak).
 */
// RLS client mock that also serves the profiles read the manager-check performs.
const setAuthWithProfile = (
  userId: string | null,
  profile: { role?: string | null; sales_coach_role?: string | null; company_id?: string | null } | null
) =>
  (createClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
    from: (t: string) => {
      if (t === "profiles") {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile }) }) }) };
      }
      throw new Error(`unexpected table ${t}`);
    },
  });
// Admin mock for readLatestWhy (GET reads the why events).
const mockAdminReadWhy = () =>
  (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: () => ({
      select: () => ({
        eq: () => ({
          in: () => ({
            order: async () => ({
              data: [{ kind: "coach.session_why_recorded", payload: { hypothesis: HYP }, created_at: "2026-08-02T00:00:00Z" }],
            }),
          }),
        }),
      }),
    }),
  });

describe("GET /why — owner-or-manager read gate", () => {
  beforeEach(() => mockAdminReadWhy());

  it("401 unauthenticated", async () => {
    setAuthWithProfile(null, null);
    expect((await GET({} as never, ctx)).status).toBe(401);
  });

  it("200 for the owning rep — returns the why", async () => {
    setAuthWithProfile("rep1", { role: "Member", sales_coach_role: null, company_id: "co1" });
    const res = await GET({} as never, ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).repHypothesis).toBe(HYP);
  });

  it("200 for a NON-owner MANAGER (coaching visibility — mirrors /list)", async () => {
    setAuthWithProfile("boss", { role: "CEO", sales_coach_role: null, company_id: "co1" });
    expect((await GET({} as never, ctx)).status).toBe(200);
  });

  it("404 for a NON-owner NON-manager peer — and does NOT leak the why", async () => {
    setAuthWithProfile("rep2", { role: "Member", sales_coach_role: null, company_id: "co1" });
    const res = await GET({} as never, ctx);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain(HYP);
  });
});

describe("GET /why on a meeting or huddle (read side of sales-only, 2026-10-13)", () => {
  beforeEach(() => mockAdminReadWhy());

  it.each(["meeting", "huddle"])("a %s answers with no why, and the stored why is not read", async (kind) => {
    setAuthWithProfile("rep1", { role: "Member", sales_coach_role: null, company_id: "co1" });
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "s1", agentId: "rep1", companyId: "co1", outcome: "sold", sessionKind: kind,
    });
    const res = await GET({} as never, ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ outcome: "sold", repHypothesis: null, systemWhy: null });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

describe("GET /why after the outcome is corrected (review 2026-12-15)", () => {
  const rows = (r: { kind: string; payload: Record<string, unknown> }[]) =>
    (createAdminClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: () => ({ select: () => ({ eq: () => ({ in: () => ({ order: async () => ({ data: r.map((x) => ({ ...x, created_at: "2026-12-15T00:00:00Z" })), error: null }) }) }) }) }),
    });
  beforeEach(() => {
    setAuth("rep1");
    (getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ agentId: "rep1", outcome: "sold", clientLabel: "Acme", context: "in_person", sessionKind: "sales" });
  });

  it("a coach read written for the old outcome is not served", async () => {
    rows([
      { kind: "coach.session_why_generated", payload: { hasSignal: true, primaryDriver: "old", outcome: "no_sale" } },
      { kind: "coach.session_why_recorded", payload: { hypothesis: HYP, outcome: "no_sale" } },
    ]);
    const body = await (await GET({} as never, ctx)).json();
    expect(body.systemWhy).toBeNull();
    expect(body.repHypothesis).toBeNull();
  });

  it("reads written for the current outcome are served; an older rep read with no outcome is kept", async () => {
    rows([
      { kind: "coach.session_why_generated", payload: { hasSignal: true, primaryDriver: "now", outcome: "sold" } },
      { kind: "coach.session_why_recorded", payload: { hypothesis: HYP } },
    ]);
    const body = await (await GET({} as never, ctx)).json();
    expect(body.systemWhy.primaryDriver).toBe("now");
    expect(body.repHypothesis).toBe(HYP);
  });
});
});

describe("POST /why — one coach's read per call and outcome (sweep 2026-12-26)", () => {
  const READ = { hasSignal: true, primaryDriver: "Price came before value.", evidence: [], repInputReflection: "", alternativeRead: null, failed: false };
  it("a second press while the first is reading is a 409 building: the AI is asked once and nothing is written twice", async () => {
    setAuth("rep1");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(generateSessionWhy).mockImplementationOnce(async () => {
      await gate;
      return READ as never;
    });
    const first = POST(req({ hypothesis: HYP }), ctx);
    await vi.waitFor(() => expect(generateSessionWhy).toHaveBeenCalledTimes(1));
    const second = await POST(req({ hypothesis: HYP }), ctx);
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ building: true });
    release();
    expect((await first).status).toBe(200);
    expect(generateSessionWhy).toHaveBeenCalledTimes(1);
    expect(inserts).toHaveLength(2); // the rep's read and the coach's, once each
    expect(claim.keys.at(-1)).toMatch(/^session_why:sess1:[0-9a-f]{64}$/);
  });
  it("a press after the coach's read was recorded gets it back: no AI call and no second system-why event", async () => {
    setAuth("rep1");
    vi.mocked(generateSessionWhy).mockResolvedValueOnce(READ as never);
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(200);
    expect(inserts).toHaveLength(2);
    // What the first run appended is what the next read finds, newest first.
    stored = (inserts as Array<{ kind: string; payload: Record<string, unknown> }>).map((r, i) => ({ kind: r.kind, payload: r.payload, created_at: `2026-12-26T00:00:0${i}Z` })).reverse();
    const again = await POST(req({ hypothesis: HYP }), ctx);
    expect(again.status).toBe(200);
    const j = await again.json();
    expect(j.systemWhy).toMatchObject({ primaryDriver: "Price came before value." });
    expect(j.systemWhyAt).toBe("2026-12-26T00:00:01Z");
    expect(generateSessionWhy).toHaveBeenCalledTimes(1);
    expect(inserts).toHaveLength(2);
    expect(inserts.filter((r) => (r as { kind: string }).kind === "coach.session_why_generated")).toHaveLength(1);
  });
  it("a coach's read recorded for an earlier outcome is not sent back for the new one", async () => {
    setAuth("rep1");
    stored = [{ kind: "coach.session_why_generated", payload: { ...READ, outcome: "sold" }, created_at: "2026-12-15T00:00:00Z" }];
    vi.mocked(generateSessionWhy).mockResolvedValueOnce(READ as never);
    expect((await POST(req({ hypothesis: HYP }), ctx)).status).toBe(200);
    expect(generateSessionWhy).toHaveBeenCalledTimes(1);
  });
});
