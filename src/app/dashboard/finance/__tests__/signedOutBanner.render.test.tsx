// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * A signed-out read on a finance banner page says the sign-in has ended, in the one sentence getJson uses, never the
 * route's "Not authenticated." (supervisor round 7, 2026-12-24). The MFA step's 401 keeps its own words.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import AnomaliesPage from "../anomalies/page";
import CardsPage from "../cards/page";
import CollectionsPage from "../collections/page";
import ContractorsPage from "../contractors/page";
import CostPerOutcomePage from "../cost-per-outcome/page";
import ForecastPage from "../forecast/page";
import InventoryPage from "../inventory/page";
import ReportsPage from "../reports/page";
import SchedulesPage from "../schedules/page";
import SegmentsPage from "../segments/page";
import UnitEconomicsPage from "../unit-economics/page";
import AssetsPage from "../assets/page";
import ControlsPage from "../controls/page";
import OpeningBalancesPage from "../opening-balances/page";
import PayrollPage from "../payroll/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

const pages = [
  { name: "Anomalies", Page: AnomaliesPage },
  { name: "Cards", Page: CardsPage },
  { name: "Collections", Page: CollectionsPage },
  { name: "Contractors", Page: ContractorsPage },
  { name: "Cost per outcome", Page: CostPerOutcomePage },
  { name: "Forecast", Page: ForecastPage },
  { name: "Inventory", Page: InventoryPage },
  { name: "Reports", Page: ReportsPage },
  { name: "AP schedules", Page: SchedulesPage },
  { name: "Segments", Page: SegmentsPage },
  { name: "Unit economics", Page: UnitEconomicsPage },
  { name: "Assets", Page: AssetsPage },
  { name: "Controls", Page: ControlsPage },
  { name: "Opening balances", Page: OpeningBalancesPage },
  { name: "Payroll", Page: PayrollPage },
] as const;

describe.each(pages)("$name", ({ Page }) => {
  it("a signed-out read says the sign-in has ended, not the route's words", async () => {
    respond(401, { error: "Not authenticated." });
    render(<Page />);
    expect((await screen.findAllByText(/Your sign-in has ended\. Sign in again\./)).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/Not authenticated/);
    // The banner offers Sign in, with Try again beside it for after (supervisor rounds 7 and 17, 2026-12-24).
    expect(screen.getAllByRole("link", { name: "Sign in" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Try again" }).length).toBeGreaterThan(0);
  });

  it("the MFA step keeps its own sentence", async () => {
    respond(401, { error: "Enter the code from your authenticator app to continue.", mfa: true });
    render(<Page />);
    expect((await screen.findAllByText(/Enter the code from your authenticator app to continue\./)).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/sign-in has ended/);
    expect(screen.getAllByRole("link", { name: "Enter the code" }).length).toBeGreaterThan(0);
  });
});
