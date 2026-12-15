// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
import CoachReadoutPage from "../page";

/**
 * The coach readout says its suggestion counts stopped (audit 2026-12-15): nothing has written an offered, accepted
 * or dismissed event since the v4 coach was retired on 2026-06-13, so a zero there is not a quiet coach.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Coach readout", () => {
  it("says the suggestion counts stopped on June 13, 2026, whatever the data", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<CoachReadoutPage />);
    expect(screen.getByRole("note").textContent).toMatch(/Suggestion counts stopped on June 13, 2026/);
  });
});
