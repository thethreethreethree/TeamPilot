// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { PracticeCriteriaCard } from "../PracticeCriteriaCard";

afterEach(cleanup);

describe("PracticeCriteriaCard (C-ENAB-17)", () => {
  it("counts hits among graded items, shows each grade and the rep's words", () => {
    render(
      <PracticeCriteriaCard
        criteria={[
          { id: "a", label: "Opening", grade: "hit", evidence: "Fiber is live on your street" },
          { id: "b", label: "Discovery", grade: "partial", evidence: "asked once" },
          { id: "c", label: "Close", grade: "missed", evidence: "" },
          { id: "d", label: "Recap", grade: "not_graded", evidence: "" },
        ]}
      />,
    );
    expect(screen.getByText("1 of 3 hit")).toBeTruthy();
    expect(screen.getByText("Partly")).toBeTruthy();
    expect(screen.getByText("Not graded")).toBeTruthy();
    expect(screen.getByText(/Fiber is live on your street/)).toBeTruthy();
  });
  it("says so when nothing was graded, and shows nothing with no items", () => {
    const { container } = render(<PracticeCriteriaCard criteria={[]} />);
    expect(container.textContent).toBe("");
    render(<PracticeCriteriaCard criteria={[{ id: "a", label: "Opening", grade: "not_graded", evidence: "" }]} />);
    expect(screen.getByText(/weren't graded this time/)).toBeTruthy();
  });
});
