// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Cross-exam round 28. /api/tasks/spawn answers a gated draft with 200 {suppressed: true, reason} and NO task
 * (src/app/api/tasks/spawn/route.ts:140). The new "cut off" check (`!json.task`) runs before the suppressed check, so the
 * person reads "The draft was cut off on the way back. Try again." — told to retry a gate that will refuse again, and the
 * gate's reason is hidden. The suppressed branch is now unreachable.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ui/Modal", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null) }));
import TaskRefinementPanel from "../TaskRefinementPanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Task panel: a draft the safety gate suppressed (cross-exam 28)", () => {
  it("says it was suppressed and why, not that the draft was cut off", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url === "/api/tasks/spawn"
        ? new Response(JSON.stringify({ suppressed: true, reason: "not enough context" }), { status: 200 })
        : new Response("{}", { status: 200 })));
    render(<TaskRefinementPanel open onClose={vi.fn()} onSaved={vi.fn()} contextType="decision" contextPayload={{ decisionId: "d1" }} />);
    expect(await screen.findByText(/Suppressed by gate: not enough context/)).toBeTruthy();
    expect(screen.queryByText(/cut off/)).toBeNull();
  });
});
