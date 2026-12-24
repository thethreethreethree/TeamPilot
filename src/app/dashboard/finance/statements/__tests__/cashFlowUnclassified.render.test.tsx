// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { resetCompanyDayCache } from "@/lib/finance/useCompanyDay";

/**
 * The Cash Flow Statement marks the unclassified row on the route's verdict (hasUnclassified), not on its own `!== 0`,
 * so a sub-cent remainder the route has judged complete is neither coloured as a gap nor printed as "$-0.00"
 * (2026-12-24, AMD-010).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));

import StatementsPage from "../page";

const empty = {
  trial_balance: { rows: [], total_debit: 0, total_credit: 0 },
  income_statement: { revenue: [], expenses: [], total_revenue: 0, total_expenses: 0, net_income: 0 },
  balance_sheet: { assets: [], liabilities: [], equity: [], total_assets: 0, total_liabilities: 0, total_equity: 0, net_income: 0 },
};

function stub(cf: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
      if (url.includes("cash-flow")) return { ok: status < 400, status, json: async () => cf };
      return { ok: true, status: 200, json: async () => (url.includes("/api/finance/statements") ? { statements: empty } : {}) };
    }),
  );
}

const sections = (unclassified: number) => [
  { section: "operating", netAmount: 120 },
  { section: "investing", netAmount: 0 },
  { section: "financing", netAmount: -20 },
  { section: "unclassified", netAmount: unclassified },
];

beforeEach(() => {
  resetCompanyDayCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const unclassifiedRow = async () => (await screen.findByText("Unclassified — not yet attributable")).closest("tr") as HTMLElement;

describe("Cash Flow Statement — the unclassified row follows the route's verdict", () => {
  it("a sub-cent remainder judged complete is not marked and prints no signed zero", async () => {
    stub({ sections: sections(-0.0001), netChange: 99.9999, hasUnclassified: false, unclassifiedAmount: -0.0001 });
    render(<StatementsPage />);
    const row = await unclassifiedRow();
    expect(row.className).not.toContain("text-amber-300");
    expect(row.textContent).toContain("$0.00");
    expect(row.textContent).not.toContain("-0.00");
    expect(document.body.textContent).not.toContain("This statement is incomplete.");
  });

  it("real unattributed money is marked and the statement says it is incomplete", async () => {
    stub({ sections: sections(10.01), netChange: 110.01, hasUnclassified: true, unclassifiedAmount: 10.01 });
    render(<StatementsPage />);
    const row = await unclassifiedRow();
    expect(row.className).toContain("text-amber-300");
    expect(row.textContent).toContain("$10.01");
    expect(document.body.textContent).toContain("This statement is incomplete.");
  });

  it("a refused answer with no error field says the statement couldn't load, instead of drawing an empty one", async () => {
    stub({ message: "Bad gateway" }, 502);
    render(<StatementsPage />);
    expect(await screen.findByText(/Couldn.t load the cash-flow statement/)).toBeTruthy();
    expect(screen.queryByText("Net change in cash")).toBeNull();
  });
});

describe("Cash Flow Statement: Try again re-reads only the cash flow (cross-exam 2026-12-24)", () => {
  it("the statements above stay on screen and are not read again", async () => {
    let cfReads = 0;
    let stmtReads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
        if (url.includes("cash-flow")) {
          cfReads += 1;
          return cfReads === 1
            ? { ok: false, status: 502, json: async () => ({ message: "Bad gateway" }) }
            : { ok: true, status: 200, json: async () => ({ sections: sections(0), netChange: 100, hasUnclassified: false, unclassifiedAmount: 0 }) };
        }
        if (url.includes("/api/finance/statements")) stmtReads += 1;
        return { ok: true, status: 200, json: async () => (url.includes("/api/finance/statements") ? { statements: empty } : {}) };
      }),
    );
    const { fireEvent } = await import("@testing-library/react");
    render(<StatementsPage />);
    await screen.findByText(/Couldn.t load the cash-flow statement/);
    const before = stmtReads;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Net change in cash")).toBeTruthy();
    expect(cfReads).toBe(2);
    expect(stmtReads).toBe(before);
    expect(screen.queryByText(/Deriving statements/i)).toBeNull();
    expect(screen.queryByText(/Couldn.t load the cash-flow statement/)).toBeNull();
  });

  it("a Try again that fails again keeps the line up while it runs and then says it still did not load", async () => {
    let cfReads = 0;
    let release: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
        if (url.includes("cash-flow")) {
          cfReads += 1;
          if (cfReads === 1) return { ok: false, status: 502, json: async () => ({}) };
          await new Promise<void>((r) => { release = r; });
          return { ok: false, status: 502, json: async () => ({}) };
        }
        return { ok: true, status: 200, json: async () => (url.includes("/api/finance/statements") ? { statements: empty } : {}) };
      }),
    );
    const { fireEvent } = await import("@testing-library/react");
    render(<StatementsPage />);
    await screen.findByText(/Couldn.t load the cash-flow statement/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Trying/ })).toBeTruthy();
    release();
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
  });

  it("while the cash flow is still being read it says so, instead of leaving the space blank", async () => {
    let release: () => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/finance/today") return { ok: true, status: 200, json: async () => ({ today: "2031-03-15" }) };
        if (url.includes("cash-flow")) {
          await new Promise<void>((r) => { release = r; });
          return { ok: true, status: 200, json: async () => ({ sections: sections(0), netChange: 100, hasUnclassified: false, unclassifiedAmount: 0 }) };
        }
        return { ok: true, status: 200, json: async () => (url.includes("/api/finance/statements") ? { statements: empty } : {}) };
      }),
    );
    render(<StatementsPage />);
    expect((await screen.findByText("Loading the cash-flow statement…")).getAttribute("role")).toBe("status");
    release();
    await waitFor(() => expect(screen.queryByText("Loading the cash-flow statement…")).toBeNull());
  });

  it("a refusal that carries its own sentence says it after ours (supervisor 2026-12-24)", async () => {
    stub({ error: "You do not have access to the cash flow." }, 403);
    render(<StatementsPage />);
    const line = await screen.findByText(/Couldn.t load the cash-flow statement/);
    expect(line.textContent).toBe("Couldn't load the cash-flow statement: You do not have access to the cash flow.");
  });
});
