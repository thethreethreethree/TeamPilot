// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { CoachingImpact, sideText } from "../CoachingImpact";

/** C-ENAB-47: team line, a row per rep, counts below 5 deals, the not-proof caption; a failure is said; 403 hides. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const stub = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("CoachingImpact", () => {
  it("shows the team and each rep, and says it is not proof", async () => {
    stub(200, { windowDays: 365, team: { coached: { won: 4, lost: 1, rate: 0.8 }, notCoached: { won: 2, lost: 2, rate: null } }, reps: [{ repId: "r1", repName: "Ana", coachedMonths: 2, coached: { won: 4, lost: 1, rate: 0.8 }, notCoached: { won: 2, lost: 2, rate: null } }] });
    render(<CoachingImpact />);
    expect(await screen.findByText("Ana")).toBeTruthy();
    expect(screen.getAllByText("80% (won 4 of 5)").length).toBe(2);
    expect(screen.getAllByText("won 2 of 4 (too few for a rate)").length).toBe(2);
    expect(screen.getByText(/does not prove the coaching caused it/)).toBeTruthy();
  });
  it("a failed read is said; a non-manager sees nothing", async () => {
    stub(500, {});
    render(<CoachingImpact />);
    expect(await screen.findByText(/Couldn.t read the deals and coaching/)).toBeTruthy();
    cleanup();
    stub(403, {});
    const { container } = render(<CoachingImpact />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
  });
  it("no closed deals reads as none, not 0%", () => {
    expect(sideText({ won: 0, lost: 0, rate: null })).toBe("no closed deals");
  });
});
