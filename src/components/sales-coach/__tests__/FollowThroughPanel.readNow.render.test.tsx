// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FollowThroughPanel } from "../FollowThroughPanel";

/**
 * "Read this call" says what happened (2026-12-24): no answer had no catch, so the button stopped and nothing was said.
 * The read may have finished on the server, so the panel is fetched again to show it rather than inviting a second one.
 */
const unread = { available: true, remote: true, read: null };
const readWire = { available: true, remote: true, read: { id: "f1", repOutcome: null, suggested: null, callbacks: [{ what: "Send the quote", due: null, quote: "send me the quote", seq: 1, atMs: null, taskId: null }] } };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function stub(post: () => Promise<Response>, afterPost: unknown) {
  let posted = false;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { posted = true; return post(); }
    return new Response(JSON.stringify(posted ? afterPost : unread), { status: 200 });
  }));
}

describe("Read this call", () => {
  // Sweep 2026-12-26: a lost answer reads the saved read back before Read this call is offered again.
  it("no answer reads the follow-through back and shows the read that finished on the server", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); }, readWire);
    render(<FollowThroughPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
    await settle();
    expect(screen.getByText("Send the quote")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an answer cut off on the way back fetches the saved read instead of showing a broken panel", async () => {
    stub(async () => new Response("{\"available\": tr", { status: 200 }), readWire);
    render(<FollowThroughPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
    await settle();
    expect(screen.getByText("Send the quote")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a refusal with a sentence says it and holds nothing", async () => {
    stub(async () => new Response(JSON.stringify({ error: "The coach couldn't read this call right now. Try again in a minute." }), { status: 502 }), unread);
    render(<FollowThroughPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("The coach couldn't read this call right now. Try again in a minute.");
    expect((screen.getByRole("button", { name: /Read this call/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  describe("a lost or busy read, judged against the route's time (sweep 2026-12-26)", () => {
    let offset = 0;
    const realNow = Date.now.bind(Date);
    function serve(post: () => Promise<Response>, gets: Array<unknown | "fail">) {
      const seen = { posts: 0, gets: 0 };
      offset = 0;
      vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
      vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
        if (init?.method === "POST") { seen.posts += 1; return post(); }
        const g = gets[Math.min(seen.gets, gets.length - 1)];
        seen.gets += 1;
        if (g === "fail") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify(g), { status: 200 });
      }));
      return seen;
    }
    const button = () => screen.getByRole("button", { name: /Read this call/ }) as HTMLButtonElement;

    it("no answer and no read yet: Read this call is held with a read-only Check again; after the time, it frees", async () => {
      const seen = serve(async () => { throw new TypeError("Failed to fetch"); }, [unread]);
      render(<FollowThroughPanel sessionId="s1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
      expect((await screen.findByText(/may still be being read\. Read this call stays off/)).closest("[role=status]")).toBeTruthy();
      await waitFor(() => expect(button().disabled).toBe(true));
      fireEvent.click(button());
      expect(seen.posts).toBe(1);
      offset = 120_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect((await screen.findByText(/has had time to finish and the follow-through still shows none/)).getAttribute("role")).toBe("alert");
      await waitFor(() => expect(button().disabled).toBe(false));
      expect(seen.posts).toBe(1);
    });

    it("the route's busy answer holds it and says the call is already being read; Check again shows the read once stored", async () => {
      serve(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 }), [unread, unread, readWire]);
      render(<FollowThroughPanel sessionId="s1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
      expect(await screen.findByText(/already being read, so Read this call stays off/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(await screen.findByText("Send the quote")).toBeTruthy();
    });

    it("a busy answer is held for the server's own run window, not the route's minute (review round 48)", async () => {
      const seen = serve(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 }), [unread]);
      render(<FollowThroughPanel sessionId="s1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
      await screen.findByText(/already being read, so Read this call stays off/);
      offset = 120_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(seen.gets).toBeGreaterThanOrEqual(3));
      expect(button().disabled).toBe(true);
      expect(screen.getByText(/already being read, so Read this call stays off/)).toBeTruthy();
      offset = 316_000;
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(button().disabled).toBe(false));
      expect(seen.posts).toBe(1);
    });

    it("a gateway page with no sentence and a read-back that fails: held behind Try again, which only reads", async () => {
      const seen = serve(async () => new Response("<html>502</html>", { status: 502 }), [unread, "fail", "fail", unread]);
      render(<FollowThroughPanel sessionId="s1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
      const line = (await screen.findByText(/could not be read again to check\. Read this call waits until\s+Try again reads it/)).closest("[role=alert]") as HTMLElement;
      expect(line).toBeTruthy();
      await waitFor(() => expect(button().disabled).toBe(true));
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
      expect(seen.posts).toBe(1);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText(/may still be being read/)).toBeTruthy();
      expect(seen.posts).toBe(1);
    });

    it("reads again by itself when the time is up", async () => {
      let n = 0;
      const seen = serve(async () => { throw new TypeError("Failed to fetch"); }, [unread]);
      vi.mocked(fetch).mockImplementation(async (_u, init) => {
        if ((init as RequestInit | undefined)?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
        n += 1;
        // The read-back after the press lands just inside the time; the next is about half a second later.
        if (n === 2) offset = 74_600;
        return new Response(JSON.stringify(n >= 3 ? readWire : unread), { status: 200 });
      });
      render(<FollowThroughPanel sessionId="s1" />);
      fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
      await screen.findByText(/may still be being read/);
      expect(await screen.findByText("Send the quote", undefined, { timeout: 4000 })).toBeTruthy();
    });

    it("the hold window is the route's own maxDuration", () => {
      const panel = readFileSync(join(process.cwd(), "src/components/sales-coach/FollowThroughPanel.tsx"), "utf8");
      const route = readFileSync(join(process.cwd(), "src/app/api/coach/remote/[id]/follow-through/route.ts"), "utf8");
      const s = panel.match(/const FOLLOW_THROUGH_MAX_S = (\d+);/)?.[1];
      expect(s).toBeTruthy();
      expect(route).toMatch(new RegExp(`export const maxDuration = ${s};`));
    });
  });
});
