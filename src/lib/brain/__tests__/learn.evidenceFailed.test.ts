import { describe, expect, it, vi, beforeEach } from "vitest";
import { makeSupabaseClient } from "../../data/__tests__/_supabaseMock";

/**
 * A failed evidence read is not "no evidence" (review 2026-12-14). The reopened read failing used to hand the model
 * the successes without the measured failures (§1.1, §4); every read failing answered "Brain unchanged". Now the
 * cycle answers ok:false, names no raw database text, and never calls the model.
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/llm", () => ({
  llmCall: vi.fn().mockResolvedValue({ text: '{"summary":"t","validated_methods":[],"disabled_suggestions":[],"known_patterns":[]}' }),
}));

import { createClient } from "@/lib/supabase/server";
import { llmCall } from "@/lib/llm";
import { runLearningCycle } from "../learn";

const row = { id: "r1", action_taken: "a", reasoning: "r", observed_outcome: "o", problems: { title: "p" } };

beforeEach(() => vi.clearAllMocks());

describe("runLearningCycle — a failed evidence read fails the cycle", () => {
  it("a failed reopened read is ok:false and the model is never called", async () => {
    let i = 0;
    const seq = [{ data: [row], error: null }, { data: null, error: { message: "relation resolutions down" } }, { data: [], error: null }];
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ resolutions: () => seq[i++] ?? { data: [] }, problems: { data: [] }, signals: { data: [] } }, []) as never,
    );
    const r = await runLearningCycle("c1");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Nothing was changed/);
    expect(r.error).not.toContain("relation");
    expect(llmCall).not.toHaveBeenCalled();
  });

  it("every read failing is ok:false, not 'Brain unchanged'", async () => {
    const down = { data: null, error: { message: "down" } };
    vi.mocked(createClient).mockResolvedValue(makeSupabaseClient({ resolutions: down, problems: down, signals: down }, []) as never);
    const r = await runLearningCycle("c1");
    expect(r.ok).toBe(false);
    expect(r.summary).not.toMatch(/unchanged/);
  });

  it("all reads succeeding still runs the cycle", async () => {
    vi.mocked(createClient).mockResolvedValue(
      makeSupabaseClient({ resolutions: { data: [row] }, problems: { data: [] }, signals: { data: [] } }, []) as never,
    );
    const r = await runLearningCycle("c1");
    expect(r.ok).toBe(true);
    expect(llmCall).toHaveBeenCalled();
  });
});
