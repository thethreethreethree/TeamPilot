// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/** C-FCST-28: a person whose Commit landed low three quarters running is marked, with the quarters behind it. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const won = (id: string, closedAt: string, amount: number) => ({ id, repId: "me", status: "won" as const, amount, closedAt });
const commit = (period: string, amount: number) => ({ userId: "me", period, category: "commit", amount, createdAt: "2026-01-01T00:00:00Z" });
const serve = (submissions: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions, targets: [] }))));
const deals = [won("a", "2026-08-01T00:00:00Z", 100), won("b", "2026-05-01T00:00:00Z", 100), won("c", "2026-02-01T00:00:00Z", 100)];

describe("ForecastBoard commit pattern", () => {
  it("three low quarters: 'Commit runs low', with each quarter in the detail", async () => {
    serve([commit("2026-Q3", 60), commit("2026-Q2", 70), commit("2026-Q1", 50)]);
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    const mark = await screen.findByText("Commit runs low");
    expect(mark.getAttribute("title")).toMatch(/3 of the last 3 quarters .*2026 Q3: Commit 60 vs 100 won/);
  });
  it("a mixed record is not marked", async () => {
    serve([commit("2026-Q3", 60), commit("2026-Q2", 200), commit("2026-Q1", 50)]);
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    await screen.findAllByRole("button", { name: "Submit" });
    expect(screen.queryByText(/Commit runs/)).toBeNull();
  });
});
