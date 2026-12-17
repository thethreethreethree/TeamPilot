// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * Unit economics and cost per outcome (review 2026-12-17): before the load, and after a failed one, the empty lists
 * said "No posted revenue or costs yet" / "Nothing has held yet" about a company that may have both. The data shows
 * only after a load succeeded. The break-even line is in the money format the page uses, not pounds.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null] }));

import UnitEconomicsPage from "../unit-economics/page";
import CostPerOutcomePage from "../cost-per-outcome/page";
import CollectionsPage from "../collections/page";
import AnomaliesPage from "../anomalies/page";
import PeriodsPage from "../periods/page";
import AssetsPage from "../assets/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
const pending = () => vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));

describe("Unit economics", () => {
  it("says it is loading, not that there is nothing", () => {
    pending();
    render(<UnitEconomicsPage />);
    expect(screen.getByText(/Loading unit economics/)).toBeTruthy();
    expect(screen.queryByText(/No posted revenue or costs yet/)).toBeNull();
  });
  it("a failed load shows the error and no empty claim", async () => {
    respond(500, { error: "db down" });
    render(<UnitEconomicsPage />);
    expect(await screen.findByText(/Could not load unit economics/)).toBeTruthy();
    expect(screen.queryByText(/No posted revenue or costs yet/)).toBeNull();
  });
  it("a loaded empty company says there is nothing yet", async () => {
    respond(200, { months: [], projects: [] });
    render(<UnitEconomicsPage />);
    expect(await screen.findByText(/No posted revenue or costs yet/)).toBeTruthy();
  });
  it("the break-even line speaks in the page's money, not pounds", async () => {
    respond(200, {
      months: [{ month: "2026-11", revenue: 1000, variable_cost: 380, fixed_cost: 500, contribution_ratio: 0.62, break_even_revenue: 806.45, undefined_because: null }],
      projects: [],
    });
    render(<UnitEconomicsPage />);
    expect(await screen.findByText(/of every \$1\.00 of revenue/)).toBeTruthy();
    expect(screen.getByText("$0.62")).toBeTruthy();
    expect(screen.queryByText(/pound/)).toBeNull();
  });
});

describe("Cost per outcome", () => {
  it("says it is loading, not that nothing has held", () => {
    pending();
    render(<CostPerOutcomePage />);
    expect(screen.getByText(/Loading cost per outcome/)).toBeTruthy();
    expect(screen.queryByText(/Nothing has held yet/)).toBeNull();
    expect(screen.queryByText(/No spending is tagged/)).toBeNull();
  });
  it("a failed load shows the error and no empty claim", async () => {
    respond(500, { error: "db down" });
    render(<CostPerOutcomePage />);
    expect(await screen.findByText(/Could not load cost per outcome/)).toBeTruthy();
    expect(screen.queryByText(/Nothing has held yet/)).toBeNull();
  });
  it("a loaded empty company says nothing is tagged yet", async () => {
    respond(200, { summary: null, coverage: null, problems: [] });
    render(<CostPerOutcomePage />);
    expect(await screen.findByText(/No spending is tagged to a problem yet/)).toBeTruthy();
  });
});

describe("Collections", () => {
  it("says it is loading, not that nothing is overdue", () => {
    pending();
    render(<CollectionsPage />);
    expect(screen.getByText(/Loading collections/)).toBeTruthy();
    expect(screen.queryByText(/Nothing overdue/)).toBeNull();
    expect(screen.queryByText(/Every overdue invoice has been chased/)).toBeNull();
  });
  it("a failed load shows the error and no zero totals", async () => {
    respond(200, { error: "db down" });
    render(<CollectionsPage />);
    expect(await screen.findByText(/Could not load the collections worklist/)).toBeTruthy();
    expect(screen.queryByText(/Nothing overdue/)).toBeNull();
    expect(screen.queryByText(/Nothing is being chased/)).toBeNull();
  });
  it("a loaded company with nothing late says so", async () => {
    respond(200, { worklist: [], policies: [{ id: "p1", stage: 1, days_overdue: 7, action: "email", label: "Reminder" }] });
    render(<CollectionsPage />);
    expect(await screen.findByText(/Nothing overdue/)).toBeTruthy();
  });
});

describe("Anomalies", () => {
  it("says it is loading, not that nothing is flagged", () => {
    pending();
    render(<AnomaliesPage />);
    expect(screen.getByText(/Loading anomalies/)).toBeTruthy();
    expect(screen.queryByText(/Nothing flagged/)).toBeNull();
  });
  it("a loaded clean company says nothing is flagged", async () => {
    respond(200, { anomalies: [] });
    render(<AnomaliesPage />);
    expect(await screen.findByText(/Nothing flagged/)).toBeTruthy();
  });
});

describe("Periods", () => {
  it("says it is loading, not that there are no periods", () => {
    pending();
    render(<PeriodsPage />);
    expect(screen.getByText(/Loading periods/)).toBeTruthy();
    expect(screen.queryByText(/No periods yet/)).toBeNull();
  });
});

describe("Assets", () => {
  it("does not say no assets are registered before the list loads", () => {
    pending();
    render(<AssetsPage />);
    expect(screen.queryByText(/No assets registered/)).toBeNull();
  });
  it("a failed load does not say no assets are registered", async () => {
    respond(200, { error: "db down" });
    render(<AssetsPage />);
    expect(await screen.findByText(/db down/)).toBeTruthy();
    expect(screen.queryByText(/No assets registered/)).toBeNull();
  });
  it("a loaded company with no assets says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(
      String(u).includes("periods") ? { periods: [] } : String(u).includes("accounts") ? { accounts: [] } : { assets: [] }), { status: 200 })));
    render(<AssetsPage />);
    expect(await screen.findByText(/No assets registered/)).toBeTruthy();
  });
});
