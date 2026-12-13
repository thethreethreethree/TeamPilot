// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { AdoptionBoard } from "../AdoptionBoard";

/** C-ENAB-32: on By deal, the deals count opens the deals where the message was said and where it never was. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const outcomes = { saidClosed: 0, saidWon: 0, notClosed: 1, notWon: 0, saidWinRate: null, notWinRate: null };
const ROW = { id: "t1", name: "Bundle", calls: 4, said: 2, rate: 0.5, goal: null, goalStatus: null };

describe("AdoptionBoard — deals on each side", () => {
  it("lists said and never-said deals with amount, stage or outcome, close date, and links", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) => Promise.resolve({
      ok: true,
      json: () => Promise.resolve(u.includes("basis=deals")
        ? { rows: [{ ...ROW, byDeal: { deals: 3, said: 2, rate: 2 / 3, saidIn: ["d1", "d2"], notIn: ["d3"], outcomes } }], deals: {
            d1: { name: "Acme", amount: 500, closeDate: "2026-12-30", stage: "Demo", status: "open" },
            d2: { name: "Bolt", amount: 9000, closeDate: null, stage: null, status: "open" },
            d3: { name: "Core", amount: null, closeDate: "2026-11-01", stage: "Proposal", status: "lost" },
          } }
        : { rows: [ROW] }),
    })));
    render(<AdoptionBoard onOpen={() => {}} />);
    await screen.findByText("Bundle");
    fireEvent.click(screen.getByRole("button", { name: "By deal" }));
    const table = await screen.findByLabelText("Adoption by deal");
    const toggle = await within(table).findByRole("button", { name: "2 of 3" });
    expect(screen.queryByText("Acme")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Said on (2)")).toBeTruthy();
    expect(screen.getByText("Never said on (1)")).toBeTruthy();
    const links = within(table).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Bolt", "Acme", "Core"]);
    expect(links[1]?.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
    expect(table.textContent).toContain("Demo · closes 2026-12-30");
    expect(table.textContent).toContain("no amount · Lost");
  });
});
