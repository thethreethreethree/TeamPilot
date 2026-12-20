// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ActivityByTier } from "../ActivityByTier";

/** C-DASH-16: tiers with per-account bars, the derived-tier rule said, hidden with no accounts, a failed read said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const reply = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("ActivityByTier", () => {
  it("shows each tier per account, with quiet accounts and the tier rule", async () => {
    reply({ days: 90, tiers: [
      { tier: 1, accounts: 2, quiet: 1, calls: 5, emails: 2, meetings: 0 },
      { tier: 2, accounts: 1, quiet: 0, calls: 1, emails: 0, meetings: 1 },
      { tier: 3, accounts: 0, quiet: 0, calls: 0, emails: 0, meetings: 0 },
    ] });
    render(<ActivityByTier scope="team" />);
    expect(await screen.findByText(/Activity by account tier — last 90 days/)).toBeTruthy();
    expect(screen.getByText("2.5 per account")).toBeTruthy();
    expect(screen.getByText(/2 accounts, 1 with nothing logged/)).toBeTruthy();
    expect(screen.getByText("No accounts in this tier.")).toBeTruthy();
    expect(screen.getByText(/largest third of accounts by deal value/)).toBeTruthy();
    expect((globalThis.fetch as unknown as { mock: { calls: string[][] } }).mock.calls[0]![0]).toContain("scope=team");
  });
  it("is hidden when no account has deals, and a failed read says so", async () => {
    reply({ days: 90, tiers: [1, 2, 3].map((tier) => ({ tier, accounts: 0, quiet: 0, calls: 0, emails: 0, meetings: 0 })) });
    const { container } = render(<ActivityByTier scope="mine" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
    cleanup();
    reply({ error: "x" }, 500);
    render(<ActivityByTier scope="mine" />);
    expect(await screen.findByText(/Couldn.t read activity by account tier/)).toBeTruthy();
  });
  it("a new scope clears the old scope's tiers while it loads (Accounts review 2026-12-21)", async () => {
    let release: (() => void) | null = null;
    const tiers = (calls: number) => ({ days: 90, tiers: [{ tier: 1, accounts: 2, quiet: 0, calls, emails: 0, meetings: 0 }, { tier: 2, accounts: 0, quiet: 0, calls: 0, emails: 0, meetings: 0 }, { tier: 3, accounts: 0, quiet: 0, calls: 0, emails: 0, meetings: 0 }] });
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("scope=team")) {
        await new Promise<void>((r) => (release = r));
        return new Response(JSON.stringify(tiers(8)));
      }
      return new Response(JSON.stringify(tiers(4)));
    }));
    const { rerender } = render(<ActivityByTier scope="mine" />);
    expect(await screen.findByText("2 per account")).toBeTruthy();
    rerender(<ActivityByTier scope="team" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText("2 per account")).toBeNull();
    release!();
    expect(await screen.findByText("4 per account")).toBeTruthy();
  });
});
