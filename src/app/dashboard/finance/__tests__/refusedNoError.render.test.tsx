// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * A refused answer whose body names no error (a gateway's {"message": …}) is a failed load on the cards, AP schedule
 * and collections pages, never the empty list that says "no cards" / "nothing scheduled" / "nobody owes us"
 * (2026-12-24). The route's own error still shows its words.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null] }));

import CardsPage from "../cards/page";
import SchedulesPage from "../schedules/page";
import CollectionsPage from "../collections/page";
import ControlsPage from "../controls/page";
import OpeningBalancesPage from "../opening-balances/page";
import PayrollPage from "../payroll/page";
import AssetsPage from "../assets/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

const pages = [
  { name: "Corporate cards", Page: CardsPage },
  { name: "AP schedules", Page: SchedulesPage },
  { name: "Collections", Page: CollectionsPage },
] as const;

describe.each(pages)("$name", ({ Page }) => {
  it("a refused answer with no error field shows the failed-load panel", async () => {
    respond(502, { message: "Bad gateway" });
    render(<Page />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Couldn.t load/);
  });

  it("the route's own error still shows its words", async () => {
    respond(500, { error: "The ledger is unreachable just now." });
    render(<Page />);
    expect(await screen.findByText(/The ledger is unreachable just now\./)).toBeTruthy();
  });
});

/** The pages that read several lists at once branch on `.error`; jsonNamingRefusal gives a refused answer one. */
const multiRead = [
  { name: "Controls", Page: ControlsPage },
  { name: "Opening balances", Page: OpeningBalancesPage },
  { name: "Payroll", Page: PayrollPage },
  { name: "Assets", Page: AssetsPage },
] as const;

describe.each(multiRead)("$name (several reads)", ({ Page }) => {
  it("refused answers with no error field show the load error, not an empty setup", async () => {
    respond(502, { message: "Bad gateway" });
    render(<Page />);
    expect(await screen.findByText(/The server had a problem\. Try again in a moment/)).toBeTruthy();
  });
});
