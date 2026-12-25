// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * "Try to surface" says what happened (2026-12-24): no answer, or a gateway page that is not JSON, threw out of the
 * handler and the row said nothing at all.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/problems", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/data/signals", () => ({ fetchSignals: async () => ({ signals: [], mode: "live-empty" }) }));
vi.mock("@/lib/data/problems", () => ({
  fetchProblems: async () => ({
    mode: "live-data",
    problems: [{ id: "p1", kind: "process", title: "Handoffs stall", diagnosis: null, status: "draft", surfaced_at: null, resolved_at: null, created_at: "2026-12-20T00:00:00Z", signalCount: 3 }],
  }),
}));

import Page from "../page";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function surfaceWith(patch: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => (init?.method === "PATCH" ? patch() : new Response("{}", { status: 404 }))));
  render(<Page />);
  fireEvent.click(await screen.findByRole("button", { name: /Try to surface/ }));
  await settle();
}

describe("Try to surface", () => {
  it("no answer says it may not be surfaced yet", async () => {
    await surfaceWith(async () => { throw new TypeError("Failed to fetch"); });
    expect(screen.getByRole("alert").textContent).toBe("The server could not be reached, so this may not be surfaced yet. Try again.");
    expect((screen.getByRole("button", { name: /Try to surface/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a gateway page that is not JSON still says it did not surface", async () => {
    await surfaceWith(async () => new Response("<html>504</html>", { status: 504 }));
    expect(screen.getByRole("alert").textContent).toBe("Could not surface.");
  });

  it("the gate's sentence is still said", async () => {
    await surfaceWith(async () => new Response(JSON.stringify({ gateHold: true, error: "Needs 2 distinct sources." }), { status: 409 }));
    expect(screen.getByRole("alert").textContent).toBe("Gate refused: Needs 2 distinct sources.");
  });
});
