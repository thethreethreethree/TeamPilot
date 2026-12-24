// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import KpiStrip from "../KpiStrip";

/**
 * The KPI strip says it couldn't load whenever the answer was refused, even one whose body names no error (a gateway's
 * {"message": …}), so a failure never reads as the calm "no activity yet" empty (2026-12-24).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("KpiStrip", () => {
  it("a refused answer with no error field says it couldn't load", async () => {
    respond(502, { message: "Bad gateway" });
    render(<KpiStrip />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load your KPIs");
  });

  it("the route's own error says it couldn't load", async () => {
    respond(500, { error: "Could not load KPIs." });
    render(<KpiStrip />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("no activity yet is a calm empty, not an alert", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ kpis: null, reason: "no_activity" }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { container } = render(<KpiStrip />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.textContent).toBe("");
  });
});
