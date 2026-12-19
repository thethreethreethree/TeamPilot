// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { AttemptItems, PracticeCriteriaCard } from "../PracticeCriteriaCard";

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

describe("AttemptItems — the manager's table (0549)", () => {
  it("shows the latest graded attempt collapsed to one line; opening it lists each item", () => {
    const { container } = render(
      <AttemptItems
        attempts={[
          { criteria: [{ id: "a", label: "Opening", grade: "missed" }] },
          { criteria: [{ id: "a", label: "Opening", grade: "hit" }, { id: "b", label: "Close", grade: "missed" }, { id: "c", label: "Tone", grade: "not_graded" }] },
        ]}
      />,
    );
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(screen.getByText("Items: 1 of 2 hit")).toBeTruthy();
    fireEvent.click(screen.getByText("Items: 1 of 2 hit"));
    const list = screen.getByRole("list", { name: "Item grades on the latest attempt" });
    expect(list.textContent).toContain("Close");
    expect(list.textContent).toContain("Missed");
    expect(list.textContent).toContain("Not graded");
  });
  it("nothing when no attempt kept grades", () => {
    const { container } = render(<AttemptItems attempts={[{}, { criteria: [] }]} />);
    expect(container.textContent).toBe("");
  });
  it("grades from an earlier attempt say so, and are never labelled the latest", () => {
    render(<AttemptItems attempts={[{ criteria: [{ id: "a", label: "Opening", grade: "missed" }] }, {}, {}]} />);
    expect(screen.getByText(/Items: 0 of 1 hit \(on attempt 1 of 3; later attempts kept no item grades\)/)).toBeTruthy();
    expect(screen.getByRole("list", { name: "Item grades on the attempt 1 of 3" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: /latest/ })).toBeNull();
  });
});
