import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The paid AI routes with no tests of their own (audit 2026-12-18): Outside View, Ripple Trace, Dissect analyze and
 * Dissect Ask Coach. Each refuses a signed-out caller (401) and a caller with no company (403) before any model call.
 */
const st = vi.hoisted(() => ({ user: null as null | { id: string }, company: null as string | null }));
const ai = vi.hoisted(() => ({ outside: vi.fn(), ripple: vi.fn(), dissect: vi.fn(), care: vi.fn() }));
vi.mock("@/lib/api/rateLimit", () => ({ rateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: st.user } }) } }) }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentCompanyId: async () => st.company }));
vi.mock("@/lib/diagnosis/outsideView", () => ({ generateOutsideViews: ai.outside }));
vi.mock("@/lib/diagnosis/rippleTrace", () => ({ traceRipples: ai.ripple }));
vi.mock("@/lib/dissect/engine", async (orig) => ({ ...(await orig<object>()), generateConversationDissect: ai.dissect }));
vi.mock("@/lib/claude", () => ({ generateCareReply: ai.care }));

import { POST as outsideView } from "../diagnosis/outside-view/route";
import { POST as rippleTrace } from "../diagnosis/ripple-trace/route";
import { POST as dissectAnalyze } from "../dissect/analyze/route";
import { POST as askCoach } from "../dissect/ask-coach/route";

const req = (body: unknown) => new Request("http://t/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never;
const CASES = [
  { name: "Outside View", run: outsideView, body: { currentRead: "The team keeps missing deadlines on reviews.", evidenceSummary: "three late reviews" }, fn: ai.outside },
  { name: "Ripple Trace", run: rippleTrace, body: { problemTitle: "Late reviews", diagnosis: "Reviews wait on one person who is overloaded every week, so they slip.", candidateAction: "Add a second reviewer" }, fn: ai.ripple },
  { name: "Dissect analyze", run: dissectAnalyze, body: { content: "A: hi\nB: hello" }, fn: ai.dissect },
  { name: "Dissect Ask Coach", run: askCoach, body: { content: "A: hi\nB: hello", question: "What went wrong?" }, fn: ai.care },
] as const;

beforeEach(() => {
  st.user = null;
  st.company = null;
  for (const f of Object.values(ai)) f.mockReset();
});

describe("paid AI routes refuse before the model", () => {
  for (const c of CASES) {
    it(`${c.name}: signed out → 401, no model call`, async () => {
      const r = await c.run(req(c.body));
      expect(r.status).toBe(401);
      expect(c.fn).not.toHaveBeenCalled();
    });
    it(`${c.name}: signed in with no company → 403, no model call`, async () => {
      st.user = { id: "u1" };
      const r = await c.run(req(c.body));
      expect(r.status).toBe(403);
      expect(c.fn).not.toHaveBeenCalled();
    });
  }
});
