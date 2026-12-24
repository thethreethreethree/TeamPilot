// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * Before the first answer these finance pages say they are loading, instead of drawing empty lists and zero totals that
 * claim there is nothing here until the data lands (finance review 2026-12-24).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
// One toast object for every render, as the real useToast gives (a memoised context value). A fresh object per render
// would re-create each page's load callback and loop its effect, which no real page does.
const toastApi = vi.hoisted(() => ({ success: () => {}, error: () => {}, info: () => {}, warn: () => {} }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ApPage from "../ap/page";
import ArPage from "../ar/page";
import BankingPage from "../banking/page";
import BudgetsPage from "../budgets/page";
import CreditNotesPage from "../credit-notes/page";
import ExpensesPage from "../expenses/page";
import PosPage from "../pos/page";
import ProfitabilityPage from "../profitability/page";
import RecurringPage from "../recurring/page";
import TaxPage from "../tax/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CLAIMS_NOTHING = /\$0\.00|No [a-zA-Z ]+[.]|Nothing [a-z ]+[.]/;

describe.each([
  { name: "Accounts Payable", Page: ApPage },
  { name: "Accounts Receivable", Page: ArPage },
  { name: "Banking", Page: BankingPage },
  { name: "Budgeting", Page: BudgetsPage },
  { name: "Credit Notes", Page: CreditNotesPage },
  { name: "Expenses", Page: ExpensesPage },
  { name: "Purchase Orders", Page: PosPage },
  { name: "Profitability", Page: ProfitabilityPage },
  { name: "Recurring Bills", Page: RecurringPage },
  { name: "Tax", Page: TaxPage },
] as const)("$name", ({ name, Page }) => {
  it("says it is loading before the first answer, and claims nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<Page />);
    expect((await screen.findByRole("status")).textContent).toBe(`Loading ${name}…`);
    expect(document.body.textContent).not.toMatch(CLAIMS_NOTHING);
  });

  // The status must also END: a page whose load forgot setLoaded(true) would say "Loading" forever (cross-examination
  // 2026-12-24 removed it from one page and this file stayed green until these cases).
  const answer = (accounts: unknown[]) =>
    vi.fn(async () => new Response(JSON.stringify({ accounts }), { status: 200, headers: { "content-type": "application/json" } }));
  const loadingGone = () => expect(screen.queryByText(`Loading ${name}…`)).toBeNull();

  // One body for every read: "accounts" is also the bank-accounts key, so the row carries gl_account_id, which the
  // database requires of a bank account (0163).
  it("leaves the loading status once a company with accounts answers", async () => {
    vi.stubGlobal("fetch", answer([{ id: "a1", code: "1000", name: "Cash", type: "asset", is_active: true, gl_account_id: "a1" }]));
    render(<Page />);
    await waitFor(loadingGone);
    expect(document.body.textContent).not.toContain("Finance isn't set up yet");
  });

  it("shows the not-set-up panel, not the loading status, for a company with no accounts", async () => {
    vi.stubGlobal("fetch", answer([]));
    render(<Page />);
    expect(await screen.findByText("Finance isn't set up yet")).toBeTruthy();
    loadingGone();
  });

  it("leaves the loading status when the first load fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<Page />);
    await waitFor(loadingGone);
  });
});
