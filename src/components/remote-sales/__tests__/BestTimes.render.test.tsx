// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { BestTimes } from "../BestTimes";
import { bestTimes } from "@/lib/coach/remote/engage/bestTime";

/** C-ENG-21: the recommendation, a shaded cell only with enough calls, a count below that, and the empty case. */
afterEach(() => cleanup());
const at = (iso: string, outcome: string, n: number) => Array.from({ length: n }, () => ({ at: iso, outcome }));

describe("BestTimes", () => {
  it("names the best times and shades only cells with enough calls", () => {
    const d = bestTimes([...at("2026-12-14T09:30:00Z", "follow_up", 4), ...at("2026-12-14T09:30:00Z", "busy", 1), ...at("2026-12-17T12:00:00Z", "follow_up", 2), ...at("2026-12-17T22:00:00Z", "busy", 1)], "UTC");
    render(<BestTimes data={{ ...d, timeZone: "UTC" }} days={30} />);
    expect(screen.getByText("Mon 8–11am")).toBeTruthy();
    expect(screen.getByText(/80% of 5/)).toBeTruthy();
    expect(screen.getByText("80%").closest("td")!.getAttribute("data-enough")).toBe("1");
    expect(screen.getByText("2").closest("td")!.getAttribute("data-enough")).toBe("0");
    expect(screen.getByText(/1 outside 8am–8pm/)).toBeTruthy();
    expect(screen.queryByText("Sat")).toBeNull();
  });
  it("says there's no recommendation with too few calls, and nothing to show with none", () => {
    const d = bestTimes(at("2026-12-14T09:30:00Z", "follow_up", 2), "UTC");
    render(<BestTimes data={{ ...d, timeZone: "UTC" }} days={30} />);
    expect(screen.getByText(/so there.s no recommendation/)).toBeTruthy();
    cleanup();
    render(<BestTimes data={{ ...bestTimes([], "UTC"), timeZone: "UTC" }} days={90} />);
    expect(screen.getByText(/No call outcomes logged in the last 90 days/)).toBeTruthy();
  });
});
