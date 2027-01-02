import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 72 (claim 2) and supervisor round 72 (B1): saving an Ask answer that lists an erased call said
 * "Couldn't save the document — try again", and a retry could never work. An Ask now leaves erased calls out, so an
 * answer still listing one was written before the erasure and may quote the customer: it is refused with a true
 * sentence (410), and the database's refusal in the minutes after an erasure is said the same way.
 */
const state = vi.hoisted(() => ({ erasedIds: [] as string[], insertError: null as null | { code: string; message: string }, inserts: 0, readFails: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: async (id: string) => ({ id, sessionKind: "sales", clientLabel: null, startedAt: "2026-12-30T10:00:00Z" }),
}));
vi.mock("@/lib/coach/remote/hidePhrases", () => ({ hiddenFrom: async () => new Set<string>() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => ({
      select: () => ({
        in: async (_k: string, ids: string[]) => (state.readFails ? { data: null, error: { message: "timeout" } } : { data: ids.map((id) => ({ id, erased_at: state.erasedIds.includes(id) ? "2027-01-02T10:00:00Z" : null })), error: null }),
      }),
      insert: () => {
        state.inserts += 1;
        if (t === "coach_documents") return { select: () => ({ maybeSingle: async () => (state.insertError ? { data: null, error: state.insertError } : { data: { id: 9 }, error: null }) }) };
        return Promise.resolve({ error: null });
      },
    }),
  }),
}));

import { ANSWER_ERASED_LINE, saveDocument } from "../coachDocuments";

const args = { db: {} as never, companyId: "co1", userId: "u1", title: "Pricing objections", sessionIds: ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"], content: "Jane said the price was too high.", citations: [] };
beforeEach(() => { state.erasedIds = []; state.insertError = null; state.inserts = 0; state.readFails = false; });

describe("cross-exam round 72: saving an Ask answer that lists an erased call", () => {
  it("is refused with the true sentence (410), and nothing is written", async () => {
    state.erasedIds = ["22222222-2222-2222-2222-222222222222"];
    expect(await saveDocument(args)).toEqual({ ok: false, status: 410, error: ANSWER_ERASED_LINE });
    expect(state.inserts).toBe(0);
  });
  it("the database's refusal in the minutes after an erasure reads the same", async () => {
    state.insertError = { code: "P0001", message: "RSS: call erased — one of these calls was just erased on request; try again in a few minutes" };
    expect(await saveDocument(args)).toEqual({ ok: false, status: 410, error: ANSWER_ERASED_LINE });
  });
  it("a failed check saves nothing and says so", async () => {
    state.readFails = true;
    expect(await saveDocument(args)).toEqual({ ok: false, status: 500, error: "Couldn't check these calls — try again." });
    expect(state.inserts).toBe(0);
  });
  it("calls not erased are saved", async () => {
    expect(await saveDocument(args)).toEqual({ ok: true, id: "9" });
  });
});
