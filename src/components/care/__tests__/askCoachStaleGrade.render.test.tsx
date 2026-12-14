// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

/**
 * Ask-Coach grades the reply draft after a 650ms pause; the LLM call takes seconds. Typing on started a second grade,
 * and whichever answered last won, so an agent could read the grade of a draft they had already rewritten
 * (review 2026-12-14). The panel now keeps only the grade of the current draft.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { AskCoachCarePanel } from "../ConversationsApp";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grade = (affirmation: string) => ({
  ok: true,
  status: 200,
  json: async () => ({ response: { classification: "good", needsImprovement: false, affirmation, conversationStarters: [] } }),
});

describe("Ask Coach — a grade for an older draft never lands over the newer one", () => {
  it("first draft answers after the second: the second's grade stays", async () => {
    let releaseFirst: () => void = () => {};
    const firstGate = new Promise<void>((r) => (releaseFirst = r));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const { draft } = JSON.parse(String(init.body)) as { draft: string };
        if (draft === "First draft") {
          await firstGate; // the server keeps going even when the browser stops listening
          return grade("Grade for the first draft");
        }
        return grade("Grade for the second draft");
      }),
    );
    const props = { conversationId: "c1", onAcceptRevision: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<AskCoachCarePanel {...props} draft="First draft" />);
    await new Promise((r) => setTimeout(r, 700)); // the first grade has started
    rerender(<AskCoachCarePanel {...props} draft="Second draft" />);
    await waitFor(() => expect(screen.getByText("Grade for the second draft")).toBeTruthy(), { timeout: 2000 });
    releaseFirst();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByText("Grade for the second draft")).toBeTruthy();
    expect(screen.queryByText("Grade for the first draft")).toBeNull();
  });
});
