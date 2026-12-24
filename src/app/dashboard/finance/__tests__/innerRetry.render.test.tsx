// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Three failure lines inside finance pages had no Try again (supervisor round 7, 2026-12-24): the Contractors filing
 * blockers, the Opening balances outstanding-difference check, and the Statements prior period. Each now reads again.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ContractorsPage from "../contractors/page";
import OpeningBalancesPage from "../opening-balances/page";
import StatementsPage from "../statements/page";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";

beforeEach(() => resetCompanyDayCache());

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("Contractors: filing blockers", () => {
  it("Try again reads again; the line goes when the check lands, and says so when it fails again", async () => {
    let round = 0;
    vi.stubGlobal("fetch", vi.fn(async () => ok({ year: 2026, rows: [], blockers: [], vendors: [], blockersUnknown: round++ < 2 })));
    render(<ContractorsPage />);
    const line = (await screen.findByText(/couldn.t check for filing blockers/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/couldn.t check for filing blockers/)).toBeNull());
  });
});

describe("Contractors: filing blockers for another year", () => {
  it("Try again reads the year on screen, not the server's default year (cross-exam round 9)", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(String(u));
      const m = /year=(\d+)/.exec(String(u));
      const y = m ? Number(m[1]) : 2026;
      return ok({ year: y, rows: [], blockers: [], vendors: [], blockersUnknown: y === 2024 });
    }));
    render(<ContractorsPage />);
    const box = (await screen.findByLabelText("Tax year")) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe("2026"));
    fireEvent.change(box, { target: { value: "2024" } });
    const line = (await screen.findByText(/couldn.t check for filing blockers/)).closest('[role="alert"]') as HTMLElement;
    const before = urls.length;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    await waitFor(() => expect(urls.length).toBeGreaterThan(before));
    expect(urls.slice(before).every((u) => u.endsWith("year=2024"))).toBe(true);
  });
});

describe("Opening balances: outstanding difference", () => {
  it("Try again reads again and the line goes when the check lands", async () => {
    let round = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("opening-balances")) return ok({ batches: [], imbalance: 0, imbalanceUnknown: round++ < 1 });
      if (url.includes("periods")) return ok({ periods: [] });
      return ok({ accounts: [] });
    }));
    render(<OpeningBalancesPage />);
    const line = (await screen.findByText(/couldn.t check whether an opening difference is outstanding/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    await waitFor(() => expect(screen.queryByText(/opening difference is outstanding/)).toBeNull());
  });
});

const stmts = (rev: number) => ({
  trial_balance: { rows: [], total_debit: 0, total_credit: 0 },
  income_statement: { revenue: [], expenses: [], total_revenue: rev, total_expenses: 0, net_income: rev },
  balance_sheet: { assets: [], liabilities: [], equity: [], total_assets: 0, total_liabilities: 0, total_equity: 0, net_income: 0 },
});

describe("Statements: prior period", () => {
  /** The current period answers; prior-period reads follow `prior`, in order. */
  function stub(prior: Array<() => Promise<Response>>) {
    let priorReads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/finance/today") return ok({ today: "2031-03-15" });
      if (url.includes("cash-flow")) return ok({ sections: [], range: null, netChange: 0, hasUnclassified: false, unclassifiedAmount: 0 });
      if (url.includes("/api/finance/statements")) {
        // Today is 2031-03-15: the periods start 2031-01-01 (This year) or 2031-03-01 (This month); a window before
        // those is a prior period.
        const from = new URL(url, "http://x").searchParams.get("from");
        if (!from || from === "2031-01-01" || from === "2031-03-01") return ok({ statements: stmts(100) });
        const next = prior[priorReads] ?? (() => Promise.resolve(ok({ statements: stmts(50) })));
        priorReads += 1;
        return next();
      }
      return ok({});
    }));
  }
  const fail = () => Promise.resolve(new Response(JSON.stringify({ error: "Could not load." }), { status: 500 }));

  it("Try again reads only the prior period, and the comparison shows when it lands", async () => {
    stub([fail]);
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("This year"));
    const line = (await screen.findByText(/Couldn.t load the prior period/)).closest('[role="alert"]') as HTMLElement;
    const before = vi.mocked(fetch).mock.calls.length;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    await waitFor(() => expect(screen.getByText(/Period over period/i)).toBeTruthy());
    expect(screen.queryByText(/Couldn.t load the prior period/)).toBeNull();
    // Only the prior window was read again, not the whole report.
    expect(vi.mocked(fetch).mock.calls.length - before).toBe(1);
  });

  it("a Try again a newer period replaced does not put its failure beside the new figures", async () => {
    let release: () => void = () => {};
    const held = () => new Promise<Response>((r) => { release = () => r(new Response(JSON.stringify({ error: "x" }), { status: 500 })); });
    stub([fail, held]);
    render(<StatementsPage />);
    fireEvent.click(await screen.findByText("This year"));
    const line = (await screen.findByText(/Couldn.t load the prior period/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    fireEvent.click(screen.getByText("This month"));
    await waitFor(() => expect(screen.getByText(/Period over period/i)).toBeTruthy());
    await act(async () => release());
    expect(screen.queryByText(/Couldn.t load the prior period/)).toBeNull();
    expect(screen.getByText(/Period over period/i)).toBeTruthy();
  });
  /** Every statements read waits until the test lets it go, in the order it was made. */
  function heldReads() {
    const waiting: Array<{ url: string; go: (r: Response) => void }> = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url === "/api/finance/today") return Promise.resolve(ok({ today: "2031-03-15" }));
      if (url.includes("cash-flow")) return Promise.resolve(ok({ sections: [], range: null, netChange: 0, hasUnclassified: false, unclassifiedAmount: 0 }));
      if (url.includes("/api/finance/statements")) return new Promise<Response>((go) => waiting.push({ url, go }));
      return Promise.resolve(ok({}));
    }));
    const take = async (match: (from: string | null) => boolean, answer: Response) => {
      await waitFor(() => expect(waiting.some((w) => match(new URL(w.url, "http://x").searchParams.get("from")))).toBe(true));
      const i = waiting.findIndex((w) => match(new URL(w.url, "http://x").searchParams.get("from")));
      const [w] = waiting.splice(i, 1);
      await act(async () => w!.go(answer));
    };
    return { take };
  }
  const isCurrent = (from: string | null) => !from || from === "2031-01-01" || from === "2031-03-01";
  const isPrior = (from: string | null) => !isCurrent(from);
  const failed = () => new Response(JSON.stringify({ error: "x" }), { status: 500 });

  // The page shows Deriving until a period's prior read lands, so a stale comparison matters where no prior read
  // follows (All time) or where an older read lands after the newer one.
  it("switching to All time takes the year's comparison away", async () => {
    const r = heldReads();
    render(<StatementsPage />);
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    fireEvent.click(await screen.findByText("This year"));
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    await r.take(isPrior, ok({ statements: stmts(50) }));
    await waitFor(() => expect(screen.getByText(/Period over period/i)).toBeTruthy());
    fireEvent.click(screen.getByText("All time"));
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    await waitFor(() => expect(screen.queryByText(/Period over period/i)).toBeNull());
  });

  it("the year's Try again landing after a switch to All time puts no comparison under All time", async () => {
    const r = heldReads();
    render(<StatementsPage />);
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    fireEvent.click(await screen.findByText("This year"));
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    await r.take(isPrior, failed());
    const line = (await screen.findByText(/Couldn.t load the prior period/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    fireEvent.click(screen.getByText("All time"));
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    await waitFor(() => expect(screen.queryByText(/Couldn.t load the prior period/)).toBeNull());
    await r.take(isPrior, ok({ statements: stmts(50) }));
    expect(screen.queryByText(/Period over period/i)).toBeNull();
  });

  it("the year's Try again landing after the month's prior read failed leaves the month's failure on screen", async () => {
    const r = heldReads();
    render(<StatementsPage />);
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    fireEvent.click(await screen.findByText("This year"));
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    await r.take(isPrior, failed());
    const line = (await screen.findByText(/Couldn.t load the prior period/)).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(line.querySelector("button") as HTMLButtonElement);
    fireEvent.click(screen.getByText("This month"));
    await r.take(isCurrent, ok({ statements: stmts(100) }));
    // The month's prior window (in 2031) fails; the year's Try again (a 2030 window) lands after it.
    await r.take((from) => isPrior(from) && !from!.startsWith("2030"), failed());
    expect(await screen.findByText(/Couldn.t load the prior period/)).toBeTruthy();
    await r.take((from) => !!from && from.startsWith("2030"), ok({ statements: stmts(50) }));
    expect(screen.getByText(/Couldn.t load the prior period/)).toBeTruthy();
    expect(screen.queryByText(/Period over period/i)).toBeNull();
  });
});
