// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * A finance page that has not loaded shows no figures and no empty state (supervisor review 2026-12-24). Under a
 * failed first load the page used to draw "$0.00", "No cards registered." or "Nothing scheduled." beneath the banner,
 * so the screen said both "we could not read this" and "there is nothing here". Before the answer it says it is
 * loading.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null] }));

import CardsPage from "../cards/page";
import SchedulesPage from "../schedules/page";
import InventoryPage from "../inventory/page";
import PayrollPage from "../payroll/page";
import ContractorsPage from "../contractors/page";
import ControlsPage from "../controls/page";
import OpeningBalancesPage from "../opening-balances/page";
import SegmentsPage from "../segments/page";
import ForecastPage from "../forecast/page";
import AnomaliesPage from "../anomalies/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

/** Words a page only says once it has read the books: a zero total, or "there is none". */
// Read from each page's own empty states (cross-examination 2026-12-24), not from the two wordings first reported.
const CLAIMS_NOTHING =
  /\$0\.00|No [a-z0-9 ]*(yet|registered|imported|granted|in the tax year)|Nothing (?:[a-z ]+ )?(yet|scheduled|tagged)|nothing to forecast|Nobody has|Every project and cost center/;

const pages = [
  { name: "Corporate cards", Page: CardsPage, loading: /Loading your cards/ },
  { name: "AP schedules", Page: SchedulesPage, loading: /Loading scheduled payments/ },
  { name: "Inventory", Page: InventoryPage, loading: /Loading inventory/ },
  { name: "Payroll", Page: PayrollPage, loading: /Loading payroll/ },
  { name: "Contractors", Page: ContractorsPage, loading: /Loading the 1099 worksheet/ },
  { name: "Controls", Page: ControlsPage, loading: /Loading your controls/ },
  { name: "Opening balances", Page: OpeningBalancesPage, loading: /Loading opening balances/ },
  { name: "Segments", Page: SegmentsPage, loading: /Loading segment profitability/ },
  { name: "Forecast", Page: ForecastPage, loading: /Loading the forecast/ },
] as const;

describe.each(pages)("$name", ({ Page, loading }) => {
  it("under a failed first load shows the banner and no zero or empty state", async () => {
    respond(500, { error: "The ledger is unreachable just now." });
    render(<Page />);
    await waitFor(() => expect(document.body.textContent).toContain("The ledger is unreachable just now"));
    expect(document.body.textContent).not.toMatch(CLAIMS_NOTHING);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("under a refused answer with no error field shows no zero or empty state", async () => {
    respond(502, { message: "Bad gateway" });
    render(<Page />);
    await screen.findByRole("alert");
    expect(document.body.textContent).not.toMatch(CLAIMS_NOTHING);
  });

  it("says it is loading before the answer, and claims nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<Page />);
    expect((await screen.findByRole("status")).textContent).toMatch(loading);
    expect(document.body.textContent).not.toMatch(CLAIMS_NOTHING);
  });
});

describe("Forecast and anomalies banners", () => {
  it("the forecast says its sentence once and keeps a reason of its own", async () => {
    respond(500, { error: "Could not build the forecast." });
    render(<ForecastPage />);
    await waitFor(() => expect(document.body.textContent).toContain("Could not build the forecast."));
    expect((document.body.textContent ?? "").split("Could not build the forecast").length - 1).toBe(1);
    expect(document.body.textContent).not.toContain("..");
    cleanup();
    respond(500, { error: "The bank feed is unreachable." });
    render(<ForecastPage />);
    await waitFor(() => expect(document.body.textContent).toContain("Could not build the forecast: The bank feed is unreachable."));
    cleanup();
    // The forecast route's own failure (src/app/api/finance/forecast/route.ts): its sentence is not said twice, its advice is kept.
    respond(500, { error: "Couldn't compute the forecast right now \u2014 please try again in a moment." });
    render(<ForecastPage />);
    await waitFor(() => expect(document.body.textContent).toContain("Could not build the forecast: please try again in a moment."));
    expect(document.body.textContent).not.toMatch(/compute the forecast/);
  });

  it("anomalies says its sentence once", async () => {
    respond(500, { error: "Could not check for anomalies." });
    render(<AnomaliesPage />);
    await waitFor(() => expect(document.body.textContent).toContain("We could not check for anomalies."));
    expect((document.body.textContent ?? "").toLowerCase().split("could not check for anomalies").length - 1).toBe(1);
    expect(document.body.textContent).not.toContain("..");
  });
});
