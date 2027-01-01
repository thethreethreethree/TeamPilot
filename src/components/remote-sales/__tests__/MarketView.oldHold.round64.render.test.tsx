// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";

/**
 * Supervisor round 64: a battlecard hold kept by the release before 465408fd8 (keyed by competitor alone) said the
 * Spectrum button stayed off while it was on. Holds are now kept under a new name: an old one shows nothing, and a hold
 * by competitor and period still says so and keeps that button off.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const comp = (name: string) => ({ name, calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] });
const RES = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [comp("Spectrum"), comp("Verizon")] };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear(); });
const button = (name: string) => screen.getByText(name).closest("tr")!.querySelector("button") as HTMLButtonElement;

describe("battlecard holds across the update", () => {
  it("an old hold by competitor alone says nothing and leaves the button on", async () => {
    window.sessionStorage.setItem("elostate-held-run:market-battlecard:remote_sales", JSON.stringify({ Spectrum: { endsAt: Date.now() + 5 * 60_000, stopped: true } }));
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("/market/topic-groups") ? json({ canManage: false, groups: [] }) : json(RES))));
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    expect(screen.queryByText(/The battlecard for Spectrum/)).toBeNull();
    expect(button("Spectrum").disabled).toBe(false);
  });
  it("a hold by competitor and period says so and keeps that button off", async () => {
    window.sessionStorage.setItem("elostate-held-run:market-battlecard-by-period:remote_sales", JSON.stringify({ "Spectrum|90": { endsAt: Date.now() + 5 * 60_000, stopped: true } }));
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("/market/topic-groups") ? json({ canManage: false, groups: [] }) : json(RES))));
    render(<MarketView module="remote_sales" />);
    await screen.findByText("Verizon");
    expect(screen.getByText(/The battlecard for Spectrum/).textContent).toMatch(/stays off/);
    expect(button("Spectrum").disabled).toBe(true);
    expect(button("Verizon").disabled).toBe(false);
  });
});
