import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabaseClient } from "../../data/__tests__/_supabaseMock";

/**
 * Review 2026-12-14: the learning cycle discarded every record_brain_learning result, so a cycle whose writes were all
 * refused still reported "Learning cycle completed" — the System claiming learning it did not keep (§4, §3.6).
 */
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/llm", () => ({
  llmCall: vi.fn().mockResolvedValue({
    text: '{"summary":"learned","validated_methods":[{"method":"m","why":"w"}],"disabled_suggestions":[],"known_patterns":[{"claim":"c"}]}',
  }),
}));

import { createClient } from "@/lib/supabase/server";
import { runLearningCycle } from "../learn";

const st = { refuse: new Set<string>() };
function client() {
  const base = makeSupabaseClient(
    { resolutions: () => ({ data: [{ id: "H1", action_taken: "a", reasoning: "r", observed_outcome: "o", problems: { title: "t" } }] }), problems: { data: [] }, signals: { data: [] } },
    [],
  ) as Record<string, unknown>;
  base.rpc = async (_fn: string, args: { p_kind: string }) =>
    st.refuse.has(args.p_kind) ? { data: null, error: { message: "permission denied" } } : { data: null, error: null };
  return base as never;
}

beforeEach(() => {
  st.refuse = new Set();
  vi.mocked(createClient).mockResolvedValue(client());
});

describe("runLearningCycle records what it claims", () => {
  it("every learning saved: ok, with the model's summary", async () => {
    const r = await runLearningCycle("co1");
    expect(r.ok).toBe(true);
    expect(r.summary).toBe("learned");
  });
  it("a refused write: not ok, and the summary says how many were not saved", async () => {
    st.refuse.add("pattern_learned");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await runLearningCycle("co1");
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/Saved 1 of 2 learnings; 1 could not be saved/);
    expect(JSON.stringify(r)).not.toContain("permission denied");
  });
});
