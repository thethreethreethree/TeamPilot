// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { KeyDeals } from "../KeyDeals";
import type { FDeal } from "@/lib/coach/remote/revenue/forecast";

afterEach(cleanup);
const deals: FDeal[] = [
  { id: "d1", name: "Acme renewal", repId: "r1", status: "open", amount: 50_000, closeDate: "2026-12-20" },
  { id: "d2", name: "Globex", repId: "r2", status: "open", amount: 20_000, closeDate: "2026-12-01" },
];
const names: Record<string, string> = { r1: "Ana", r2: "Bo" };

describe("KeyDeals", () => {
  it("names each deal with owner, category, close date and warning; a passed close date says so", () => {
    render(<KeyDeals deals={deals} categories={{ d1: "commit" }} period="2026-Q4" today="2026-12-13" judge={(d) => (d.id === "d2" ? "at_risk" : "ok")} nameOf={(id) => names[id] ?? null} />);
    const box = screen.getByRole("region", { name: "Key deals" });
    expect(box.textContent).toContain("the 2 open deals closing this quarter");
    expect(box.textContent).toContain("1 at risk");
    const items = within(box).getAllByRole("listitem");
    expect(items[0]!.textContent).toContain("Acme renewal");
    expect(items[0]!.textContent).toContain("Ana · Commit · closes 2026-12-20");
    expect(within(items[0]!).getByRole("link").getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
    expect(items[1]!.textContent).toContain("Bo · No category · closes 2026-12-01");
    expect(items[1]!.textContent).toContain("close date passed");
    expect(items[1]!.textContent).toContain("At risk");
  });

  it("shows nothing when no priced deal closes in the quarter", () => {
    render(<KeyDeals deals={deals} categories={{}} period="2027-Q1" today="2026-12-13" judge={() => "ok"} nameOf={() => null} />);
    expect(screen.queryByRole("region", { name: "Key deals" })).toBeNull();
  });
});
