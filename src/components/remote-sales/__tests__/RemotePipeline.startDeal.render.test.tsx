// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** C-DASH-17: ?new=1&org= opens the new-deal form with the company filled in; without it the form stays shut. */
const q = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams(q.search) }));
vi.mock("@/lib/hooks/useCurrentUserRole", async (orig) => ({ ...((await orig()) as object), useIsSalesCoachManager: () => false, useCurrentUserRole: () => "staff" }));
import { RemotePipeline } from "../RemotePipeline";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const MINE = { prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "rep-1" };

describe("pipeline — start a deal from an account", () => {
  it("opens the form with the company filled in", async () => {
    q.search = "new=1&org=Acme%20%26%20Co";
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ({ ok: true, json: async () => (String(u).includes("/api/coach/remote/prospects") ? MINE : {}) })));
    render(<RemotePipeline />);
    expect(await screen.findByDisplayValue("Acme & Co")).toBeTruthy();
  });
  it("stays shut without it", async () => {
    q.search = "";
    vi.stubGlobal("fetch", vi.fn(async (u: string) => ({ ok: true, json: async () => (String(u).includes("/api/coach/remote/prospects") ? MINE : {}) })));
    render(<RemotePipeline />);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByDisplayValue("Acme & Co")).toBeNull();
  });
});
