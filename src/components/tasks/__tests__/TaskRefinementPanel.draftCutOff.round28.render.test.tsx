// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** Cross-exam round 28: the draft's cut-off check had no test (removing it showed "Cannot read properties of undefined"). */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ui/Modal", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null) }));
import TaskRefinementPanel from "../TaskRefinementPanel";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Task panel: a draft cut off on the way back (cross-exam 28)", () => {
  it("says it was cut off, never a parser or property error", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/tasks/spawn" ? new Response("{\"task\": {\"ti", { status: 200 }) : new Response("{}", { status: 200 })));
    render(<TaskRefinementPanel open onClose={vi.fn()} onSaved={vi.fn()} contextType="decision" contextPayload={{ decisionId: "d1" }} />);
    // Sweep 2026-12-26: a 2xx cut off means the run ended, so the shared paid-run line frees drafting at once.
    expect(await screen.findByText(/The draft did not come back here, and that run has had time to finish/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Draft it again" })).toBeTruthy();
    expect(screen.queryByText(/Cannot read|undefined|JSON/)).toBeNull();
  });
});
