// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/** 2026-12-24 sweep: a failed Coach Assessment said to try again shortly with nothing to press; it now has Try again. */
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => children ?? null }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({ useExperienceMode: () => ({ isExpert: false, loaded: true }) }));

import CoachAssessmentPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Coach Assessment failure line", () => {
  it("Try again reads once more and shows the roster", async () => {
    let down = true;
    vi.stubGlobal("fetch", vi.fn(async () => (down ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ roster: { windowDays: 30, agents: [], noData: [], bounded: false } })))));
    render(<CoachAssessmentPage />);
    const line = (await screen.findByText(/Couldn.t load the assessment right now/)).closest('[role="alert"]') as HTMLElement;
    expect(line.textContent).not.toMatch(/shortly/);
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No graded replies yet/)).toBeTruthy();
  });
});
