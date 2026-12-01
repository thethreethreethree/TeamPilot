import { describe, it, expect, vi } from "vitest";

/**
 * Pre-Zoom audit 2026-12-01: the smart-tracker and objection reads label a WHOLE call against fixed definitions —
 * extraction over an unbounded transcript, the class that starved the reasoning model to an empty answer (2026-07-30,
 * 2026-08-13). Like pitch_score and the meeting dissect, they ask for the non-reasoning model.
 */
vi.mock("server-only", () => ({}));
const runBrainCall = vi.fn(async (_a: unknown) => ({ text: "{}", model: "m", provider: "p", gate: { guidanceEnabled: true }, brainVersion: 1, suppressed: false }));
vi.mock("@/lib/brain", () => ({ runBrainCall: (a: unknown) => runBrainCall(a) }));
vi.mock("@/lib/llm", () => ({ llmCall: vi.fn(async () => ({ text: "{}", model: "m", provider: "p" })) }));

import { objectionReadCoach, smartTrackerCoach } from "../claude";
import { DEEPSEEK_NONREASONING_MODEL } from "@/lib/llm/deepseek";

describe("extraction reads use the non-reasoning model", () => {
  it.each([
    ["objections", objectionReadCoach],
    ["smart trackers", smartTrackerCoach],
  ] as const)("%s", async (_n, fn) => {
    runBrainCall.mockClear();
    await fn({ companyId: "co1", systemPrompt: "S", userMessage: "U", sessionId: "s1" });
    expect(JSON.stringify(runBrainCall.mock.calls[0]?.[0] ?? {})).toContain(DEEPSEEK_NONREASONING_MODEL);
  });
});
