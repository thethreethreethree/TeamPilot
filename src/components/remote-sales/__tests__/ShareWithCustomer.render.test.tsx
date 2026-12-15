// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ShareWithCustomer } from "../ShareWithCustomer";

/** Share with the customer (0399): switched off says why and offers nothing; someone not allowed sees nothing. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("ShareWithCustomer", () => {
  it("switched off: the reason, no Make a link", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ enabled: false, offMessage: "Sharing calls with customers is switched off until the recording-notice wording is settled. Nothing has been shared.", links: [] }))));
    render(<ShareWithCustomer sessionId="s1" />);
    expect(await screen.findByText(/switched off until the recording-notice wording is settled/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make a link" })).toBeNull();
  });
  it("not the rep or an admin (404): nothing shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    const { container } = render(<ShareWithCustomer sessionId="s1" />);
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });
  it("a player's count says page loads, not plays; a link's says opened (rss-p10b review)", async () => {
    const at = "2099-01-01T00:00:00Z";
    const links = [
      { id: "p1", kind: "player", clip: null, expiresAt: at, revokedAt: null, createdAt: at, views: 3, lastViewedAt: null },
      { id: "l1", kind: "link", clip: null, expiresAt: at, revokedAt: null, createdAt: at, views: 1, lastViewedAt: null },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ enabled: true, offMessage: null, origin: "https://x", links }))));
    render(<ShareWithCustomer sessionId="s1" />);
    expect(await screen.findByText("loaded 3 times (page loads, not plays)")).toBeTruthy();
    expect(screen.getByText("opened 1 time")).toBeTruthy();
  });
  it("a double click on Make a link makes one link, not two (audit 2026-12-15)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts += 1;
        await gate;
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ enabled: true, offMessage: null, origin: "https://x", links: [] }));
    }));
    render(<ShareWithCustomer sessionId="s1" />);
    const make = await screen.findByRole("button", { name: /Make a (link|player)/ });
    fireEvent.click(make);
    fireEvent.click(make);
    expect(posts).toBe(1);
    release();
    await waitFor(() => expect((make as HTMLButtonElement).disabled).toBe(false));
    expect(posts).toBe(1);
  });
  it("Revoke asks first and says the customer loses access; Keep it sends nothing (audit 2026-12-15)", async () => {
    const at = "2099-01-01T00:00:00Z";
    const links = [{ id: "l1", kind: "link", clip: null, expiresAt: at, revokedAt: null, createdAt: at, views: 0, lastViewedAt: null }];
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ enabled: true, offMessage: null, origin: "https://x", links }));
    }));
    render(<ShareWithCustomer sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke…" }));
    expect(screen.getByText("The customer loses access now.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Revoke…" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(posts).toEqual([{ revoke: "l1" }]));
  });
});
