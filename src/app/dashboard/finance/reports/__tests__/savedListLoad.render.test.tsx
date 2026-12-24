// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

/**
 * The saved reports list says "Nothing saved yet." only after the list was read (2026-12-24). Under a failed first read
 * it used to say so beneath the banner, so the page claimed both "we could not read your reports" and "you have none".
 * The report builder stays on screen either way.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null] }));

import ReportsPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("Reports — the saved list", () => {
  it("under a failed first read shows the banner, the builder, and no empty list", async () => {
    respond(500, { error: "The ledger is unreachable just now." });
    render(<ReportsPage />);
    await waitFor(() => expect(document.body.textContent).toContain("The ledger is unreachable just now"));
    expect(document.body.textContent).not.toContain("Nothing saved yet.");
    expect(document.body.textContent).not.toContain("Save a report above first");
    expect(screen.getByLabelText("Measure")).toBeTruthy();
  });

  it("says it is loading before the answer", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<ReportsPage />);
    expect((await screen.findByRole("status")).textContent).toMatch(/Loading saved reports/);
    expect(document.body.textContent).not.toContain("Nothing saved yet.");
  });

  it("an empty answer says nothing is saved", async () => {
    respond(200, { reports: [] });
    render(<ReportsPage />);
    expect(await screen.findByText("Nothing saved yet.")).toBeTruthy();
    expect(document.body.textContent).toContain("Save a report above first");
  });
});
