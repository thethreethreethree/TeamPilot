// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";

/**
 * A finance banner says "Could not load X" once and ends in one full stop when the route's own error only restates it
 * (supervisor review 2026-12-24: "Could not load inventory: Could not load inventory..").
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null] }));

import InventoryPage from "../inventory/page";
import CardsPage from "../cards/page";
import UnitEconomicsPage from "../unit-economics/page";
import ControlsPage from "../controls/page";
import PayrollPage from "../payroll/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe.each([
  { name: "Inventory", Page: InventoryPage, error: "Could not load inventory.", shown: "Could not load inventory." },
  { name: "Cards", Page: CardsPage, error: "Could not load cards.", shown: "Could not load your cards." },
  { name: "Unit economics", Page: UnitEconomicsPage, error: "Could not load.", shown: "Could not load unit economics." },
] as const)("$name banner", ({ Page, error, shown }) => {
  it("says its sentence once, with one full stop", async () => {
    respond(500, { error });
    render(<Page />);
    await waitFor(() => expect(document.body.textContent).toContain(shown));
    const text = document.body.textContent ?? "";
    expect(text.split("Could not load").length - 1).toBe(1);
    expect(text).not.toContain("..");
  });

  it("keeps a reason of its own", async () => {
    respond(403, { error: "Only finance staff can see this." });
    render(<Page />);
    await waitFor(() => expect(document.body.textContent).toContain(`${shown.replace(/\.$/, "")}: Only finance staff can see this.`));
  });
});

/** One failing read among several: the banner names it, instead of dropping it as a repeat (cross-examination 2026-12-24). */
const oneFails = (failing: string, status: number, body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.startsWith(failing)
        ? new Response(JSON.stringify(body), { status })
        : new Response(JSON.stringify({ roles: [], policies: [], mileage: [], perDiem: [], fx: [], delegations: [], members: [], accounts: [], runs: [], periods: [], today: "2031-03-15" }), { status: 200 }),
    ),
  );

describe("a page that reads several lists names the read that failed", () => {
  it("Controls, when only the roles read is refused", async () => {
    oneFails("/api/finance/roles", 500, { error: "Could not load finance roles." });
    render(<ControlsPage />);
    await waitFor(() => expect(document.body.textContent).toContain("Could not load your controls: Could not load finance roles."));
  });

  it("Payroll, when the periods answer has no list", async () => {
    oneFails("/api/finance/periods", 200, {});
    render(<PayrollPage />);
    await waitFor(() => expect(document.body.textContent).toContain("Could not load payroll: Couldn't load the accounting periods."));
  });

  it("Payroll, when only the periods read is refused with no error field", async () => {
    oneFails("/api/finance/periods", 502, { message: "Bad gateway" });
    render(<PayrollPage />);
    await waitFor(() => expect(document.body.textContent).toContain("Could not load payroll: The server had a problem. Try again in a moment."));
  });
});
