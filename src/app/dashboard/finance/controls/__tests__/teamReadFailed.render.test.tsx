// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

/**
 * The team list is a side read on Finance controls (review 2026-12-14): its failure must not blank the page, and the
 * colleague picker says it couldn't load rather than offering nobody.
 */

vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }) }));

import ControlsPage from "../page";

function stubFetch(team: "ok" | "error" | "html") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
      if (url.includes("/api/team")) {
        if (team === "ok") return ok({ members: [{ id: "m1", full_name: "Casey Colleague" }] });
        if (team === "error") return { ok: false, status: 500, json: async () => ({ error: "boom" }) };
        return { ok: false, status: 502, json: async () => { throw new SyntaxError("Unexpected token <"); } };
      }
      if (url.includes("roles")) return ok({ roles: [] });
      if (url.includes("expense-policies")) return ok({ policies: [] });
      if (url.includes("rates")) return ok({ mileage: [], perDiem: [], fx: [] });
      if (url.includes("delegations")) return ok({ delegations: [] });
      if (url.includes("accounts")) return ok({ accounts: [] });
      return ok({});
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Finance controls — a failed team read", () => {
  it("team errors: picker says so, page still renders", async () => {
    stubFetch("error");
    render(<ControlsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't load your team/i)).toBeTruthy());
    expect(screen.queryByText(/Couldn't load Finance controls/i)).toBeNull();
  });
  it("team answers non-JSON: picker says so, page still renders", async () => {
    stubFetch("html");
    render(<ControlsPage />);
    await waitFor(() => expect(screen.getByText(/Couldn't load your team/i)).toBeTruthy());
    expect(screen.queryByText(/Couldn't load Finance controls/i)).toBeNull();
  });
  it("team loads: the colleague is offered and no notice", async () => {
    stubFetch("ok");
    render(<ControlsPage />);
    await waitFor(() => expect(screen.getByText("Casey Colleague")).toBeTruthy());
    expect(screen.queryByText(/Couldn't load your team/i)).toBeNull();
  });
});
