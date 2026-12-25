import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cross-exam round 39, survivor 4: fetchDecisions tells an empty table (read, no decisions yet) from a failed read. With
 * `empty` always false, a company's first decision persisted with no answer had its re-read called unreadable.
 */
const answer = vi.hoisted(() => ({ data: [] as unknown[] | null, error: null as { message: string } | null }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    from: () => ({ select: () => ({ order: async () => ({ data: answer.data, error: answer.error }) }) }),
  }),
}));

import { fetchDecisions } from "../decisions";

beforeEach(() => {
  answer.data = [];
  answer.error = null;
});

describe("fetchDecisions: an empty table is not a failed read", () => {
  it("a table read with no rows says empty, with the sample list shown", async () => {
    const r = await fetchDecisions();
    expect(r.isMock).toBe(true);
    expect(r.empty).toBe(true);
  });

  it("a failed read is not empty", async () => {
    answer.data = null;
    answer.error = { message: "boom" };
    const r = await fetchDecisions();
    expect(r.isMock).toBe(true);
    expect(r.empty).toBe(false);
  });

  it("real rows are not the sample", async () => {
    answer.data = [{ id: "d1", title: "T", outcome: "O", execution_status: "pending", created_at: "2026-12-01T00:00:00Z", decision_dialogues: [] }];
    const r = await fetchDecisions();
    expect(r.isMock).toBe(false);
    expect(r.decisions).toHaveLength(1);
  });
});
