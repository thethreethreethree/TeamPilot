// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";

/**
 * A first load the route refused in its own words shows those words on the could-not-load panel, not only "Couldn't
 * load". Signed out, the panel offers Sign in instead of a Try again that cannot work (supervisor round 7, 2026-12-24).
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ApPage from "../ap/page";
import ExpensesPage from "../expenses/page";
import RecurringPage from "../recurring/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
const count = (re: RegExp) => (document.body.textContent?.match(new RegExp(re.source, "g")) ?? []).length;

describe.each([
  { name: "Accounts Payable", Page: ApPage, title: /Couldn.t load Accounts Payable/ },
  { name: "Expenses", Page: ExpensesPage, title: /Couldn.t load Expenses/ },
  { name: "Recurring bills", Page: RecurringPage, title: /Couldn.t load Recurring Bills/ },
] as const)("$name first load", ({ Page, title }) => {
  it("signed out: the panel says the sign-in has ended, once, and offers Sign in beside Try again", async () => {
    window.history.pushState({}, "", "/dashboard/finance/somewhere?x=1");
    respond(401, { error: "Not authenticated." });
    render(<Page />);
    const panel = (await screen.findByText(title)).closest('[role="alert"]') as HTMLElement;
    expect(panel.textContent).toContain("Your sign-in has ended. Sign in again.");
    expect(count(/Your sign-in has ended/)).toBe(1);
    expect(within(panel).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fdashboard%2Ffinance%2Fsomewhere%3Fx%3D1");
    expect(within(panel).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("owing the authenticator code: the panel keeps the sentence and offers the code screen", async () => {
    window.history.pushState({}, "", "/dashboard/finance/somewhere");
    respond(401, { error: "Enter the code from your authenticator app to continue.", mfa: true });
    render(<Page />);
    const panel = (await screen.findByText(title)).closest('[role="alert"]') as HTMLElement;
    expect(panel.textContent).toContain("Enter the code from your authenticator app to continue.");
    expect(within(panel).getByRole("link", { name: "Enter the code" }).getAttribute("href")).toBe("/login/verify?next=%2Fdashboard%2Ffinance%2Fsomewhere");
    expect(within(panel).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("refused: the panel says the route's sentence and keeps Try again", async () => {
    respond(403, { error: "You do not have access to this." });
    render(<Page />);
    const panel = (await screen.findByText(title)).closest('[role="alert"]') as HTMLElement;
    expect(panel.textContent).toContain("You do not have access to this.");
    expect(count(/You do not have access to this/)).toBe(1);
    expect(within(panel).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(within(panel).queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("a failure with no sentence of its own stays generic", async () => {
    respond(502, {});
    render(<Page />);
    const panel = (await screen.findByText(title)).closest('[role="alert"]') as HTMLElement;
    expect(panel.textContent).toContain("Its data did not arrive");
    expect(panel.textContent).not.toMatch(/answered|502/);
  });
});
