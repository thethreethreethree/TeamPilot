// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * A finance banner that says a page could not load offers Try again, which reads the page again: before, the only way
 * back was reloading the whole page (2026-12-24 sweep). A second failure says so; a read that lands clears the banner.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import InventoryPage from "../inventory/page";
import CardsPage from "../cards/page";
import UnitEconomicsPage from "../unit-economics/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const okBody = { items: [], discrepancies: [], shrinkage: [], missingCogs: [], cards: [], transactions: [], months: [], accounts: [], periods: [], today: "2031-03-15" };

/** The first `fails` rounds of reads are refused; every read after them answers. */
function reads(fails: number) {
  let round = 0;
  const seen: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    seen.push(String(url));
    return round < fails ? new Response(JSON.stringify({ error: "Could not load." }), { status: 500 }) : new Response(JSON.stringify(okBody), { status: 200 });
  }));
  return { next: () => { round += 1; }, seen };
}

describe.each([
  { name: "Inventory", Page: InventoryPage, shown: /Could not load inventory/ },
  { name: "Cards", Page: CardsPage, shown: /Could not load your cards/ },
  { name: "Unit economics", Page: UnitEconomicsPage, shown: /Could not load unit economics/ },
] as const)("$name banner", ({ Page, shown }) => {
  it("Try again reads the page again and the banner goes when it lands", async () => {
    const r = reads(1);
    render(<Page />);
    const banner = (await screen.findByText(shown)).closest('[role="alert"]') as HTMLElement;
    const before = r.seen.length;
    r.next();
    fireEvent.click(within(banner).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(shown)).toBeNull());
    expect(r.seen.length).toBeGreaterThan(before);
  });

  it("a Try again that fails again says it still did not load", async () => {
    reads(2);
    render(<Page />);
    const banner = (await screen.findByText(shown)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(banner).getByRole("button", { name: "Try again" }));
    expect(await within(banner).findByText(/It still did not load/)).toBeTruthy();
  });
});
