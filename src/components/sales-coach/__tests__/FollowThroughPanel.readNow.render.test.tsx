// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { FollowThroughPanel } from "../FollowThroughPanel";

/**
 * "Read this call" says what happened (2026-12-24): no answer had no catch, so the button stopped and nothing was said.
 * The read may have finished on the server, so the panel is fetched again to show it rather than inviting a second one.
 */
const unread = { available: true, remote: true, read: null };
const readWire = { available: true, remote: true, read: { id: "f1", repOutcome: null, suggested: null, callbacks: [{ what: "Send the quote", due: null, quote: "send me the quote", seq: 1, atMs: null, taskId: null }] } };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stub(post: () => Promise<Response>, afterPost: unknown) {
  let posted = false;
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { posted = true; return post(); }
    return new Response(JSON.stringify(posted ? afterPost : unread), { status: 200 });
  }));
}

describe("Read this call", () => {
  it("no answer says so, and shows the read if it finished on the server", async () => {
    stub(async () => { throw new TypeError("Failed to fetch"); }, readWire);
    render(<FollowThroughPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("The server could not be reached, so the call may have been read anyway. If it was, it shows here; if not, read it again.");
    expect(screen.getByText("Send the quote")).toBeTruthy();
  });

  it("an answer cut off on the way back fetches the saved read instead of showing a broken panel", async () => {
    stub(async () => new Response("{\"available\": tr", { status: 200 }), readWire);
    render(<FollowThroughPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
    await settle();
    expect(screen.getByText("Send the quote")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a refusal without a sentence still says it could not read the call", async () => {
    stub(async () => new Response("<html>502</html>", { status: 502 }), unread);
    render(<FollowThroughPanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Read this call/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read the call.");
  });
});
