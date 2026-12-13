// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { TrainingImpact } from "../TrainingImpact";

/** C-ENAB-38: a row per scenario with before/after; the not-proof caption; a failure is said; 403 hides. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const stub = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("TrainingImpact", () => {
  it("shows each scenario's completers before and after", async () => {
    stub(200, { windowDays: 365, programs: [{ scenarioId: "s1", title: "Price objection", reps: 3, before: { won: 2, lost: 4, rate: 1 / 3 }, after: { won: 1, lost: 1, rate: null } }] });
    render(<TrainingImpact />);
    expect(await screen.findByText("Price objection")).toBeTruthy();
    expect(screen.getByText("33% (won 2 of 6)")).toBeTruthy();
    expect(screen.getByText("won 1 of 2 (too few for a rate)")).toBeTruthy();
    expect(screen.getByText(/does not prove the practice caused it/)).toBeTruthy();
  });
  it("a failed read is said; a non-manager sees nothing", async () => {
    stub(500, {});
    render(<TrainingImpact />);
    expect(await screen.findByText(/Couldn.t read the practice and deals/)).toBeTruthy();
    cleanup();
    stub(403, {});
    const { container } = render(<TrainingImpact />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
  });
});
