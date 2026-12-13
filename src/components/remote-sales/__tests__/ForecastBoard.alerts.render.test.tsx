// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/** C-FCST-23: the board raises its own numbers as alerts; none when nothing crosses a line. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deals = [
  { id: "w", repId: "me", status: "won" as const, amount: 1000, closedAt: "2026-10-20T00:00:00Z" },
  { id: "o", repId: "me", status: "open" as const, amount: 900, closeDate: "2026-12-15" },
];
const stub = (targets: unknown[]) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets }))));

describe("ForecastBoard alerts", () => {
  it("behind pace and short of pipeline, in words with the numbers", async () => {
    stub([{ userId: "me", period: "2026-Q4", amount: 10_000 }]);
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    const box = await screen.findByRole("region", { name: "Forecast alerts" });
    expect(box.textContent).toMatch(/You: \$5,304 behind pace/);
    expect(box.textContent).toMatch(/\$9,000 still needed, \$900 open closing this quarter — \$8,100 more pipeline needed/);
  });
  it("no target: no alerts card", async () => {
    stub([]);
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    await screen.findAllByRole("button", { name: "Submit" });
    expect(screen.queryByRole("region", { name: "Forecast alerts" })).toBeNull();
  });
});
