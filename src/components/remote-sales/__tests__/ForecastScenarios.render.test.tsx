// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { ForecastScenarios } from "../ForecastScenarios";

afterEach(cleanup);
const deals = [
  { id: "c", repId: "r1", status: "open" as const, amount: 1000, closeDate: "2026-11-20" },
  { id: "b", repId: "r1", status: "open" as const, amount: 2000, closeDate: "2026-11-20" },
  { id: "p", repId: "r1", status: "open" as const, amount: 4000, closeDate: "2026-11-20" },
  { id: "u", repId: "r1", status: "open" as const, amount: null, closeDate: "2026-11-20" },
  { id: "w", repId: "r1", status: "won" as const, amount: 3000, closeDate: "2026-10-05", closedAt: "2026-10-05T00:00:00Z" },
];
const cats = { c: "commit", b: "best_case", p: "pipeline", u: "commit" };

describe("ForecastScenarios (C-FCST-12)", () => {
  it("Low, High and What if against the target; typing a percent moves only What if", () => {
    render(<ForecastScenarios deals={deals} categories={cats} period="2026-Q4" who={[{ label: "You", userId: "r1", target: 8000 }]} />);
    const row = screen.getByText("You").closest("tr")!;
    expect(within(row).getAllByText("$4,000")).toHaveLength(2); // Low and What if start equal
    expect(within(row).getByText("$6,000")).toBeTruthy();
    expect(within(row).getAllByText("50% of target")).toHaveLength(2);
    expect(within(row).getByText("1 open deal with no amount add nothing")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Pipeline percent"), { target: { value: "25" } });
    expect(within(row).getByText("$5,000")).toBeTruthy();
    expect(within(row).getByText("$4,000")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Commit percent"), { target: { value: "900" } });
    expect((screen.getByLabelText("Commit percent") as HTMLInputElement).value).toBe("100");
  });
  it("no target shows no percent; nobody to show renders nothing", () => {
    render(<ForecastScenarios deals={deals} categories={cats} period="2026-Q4" who={[{ label: "Team", target: null }]} />);
    expect(screen.queryByText(/of target/)).toBeNull();
    cleanup();
    const { container } = render(<ForecastScenarios deals={deals} categories={cats} period="2026-Q4" who={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
