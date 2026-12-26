// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { MarketView } from "../MarketView";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

// cx59: a failed Copy says "select the text instead", but the card's error branch replaces the battlecard text, so the
// paid card is no longer on the page while its UnsavedResult mark (shown={!!card?.text}) keeps holding the update.
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const MARKET = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [{ name: "Spectrum", calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] }] };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("Market battlecard after a failed Copy (cx59)", () => {
  it("still shows the card it asks the person to select, so the mark matches what is on screen", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => { throw new Error("denied"); }) }, configurable: true });
    vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/coach/remote/market/battlecard" ? json({ answer: "Price went up on renewal.", citations: [], calls: 3 }) : url.includes("/market/topic-groups") ? json({ canManage: false, groups: [] }) : json(MARKET))));
    render(<MarketView module="remote_sales" />);
    fireEvent.click(await screen.findByRole("button", { name: "Battlecard" }));
    const card = await screen.findByRole("region", { name: "Battlecard: Spectrum" });
    await waitFor(() => expect(card.textContent).toMatch(/Price went up on renewal/));
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText(/Couldn't copy — select the text instead/)).toBeTruthy();
    expect(hasUnsentTyping()).toBe(true); // the mark still holds the update
    expect(screen.getByRole("region", { name: "Battlecard: Spectrum" }).textContent).toMatch(/Price went up on renewal/);
  });
});
