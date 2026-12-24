// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * 2026-12-24 sweep: the asset readout said "Try again shortly" with nothing to press, and said the failure twice; the
 * team-check digest said only that it could not load. Each failure line now has Try again, which reads again.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }) }));

import AssetReadoutPage from "../asset-readout/page";
import TeamCheckPage from "../team-check/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("admin failure lines offer Try again", () => {
  it("asset readout: one line says it failed, without 'Try again shortly', and Try again reads again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { reads += 1; return json({}, 500); }));
    render(<AssetReadoutPage />);
    const line = (await screen.findByText(/Couldn.t load the asset readout right now/)).closest('[role="alert"]') as HTMLElement;
    expect(line.textContent).not.toMatch(/shortly/);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads).toBe(2));
  });
  it("team check: a failed digest has Try again, which shows the digest when it reads", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async () => (fail ? json({ error: "Database busy." }, 500) : json({ rows: [], staleDays: 4 }))));
    render(<TeamCheckPage />);
    const line = (await screen.findByText(/Couldn.t load the digest/)).closest('[role="alert"]') as HTMLElement;
    fail = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/Couldn.t load the digest/)).toBeNull());
  });
});
