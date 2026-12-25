// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }) }));

import { StartSessionPanel } from "../StartSessionPanel";

/**
 * Supervisor round 28: the start panel on Sessions, Remote Today and Remote Calls home was still a plain fetch. A
 * dropped connection said "Couldn't reach the server ... try again" and a gateway page said "Couldn't start", with the
 * form still filled, and the route has no duplicate guard, so a second press made a second session. It now behaves as
 * the Sales Coach home start does.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.push.mockClear();
});

function serve(answer: () => Promise<Response>) {
  const seen = { posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/coach/sales-session") { seen.posts += 1; return answer(); }
    return new Response("{}", { status: 200 });
  }));
  return seen;
}
const start = () => {
  render(<StartSessionPanel module="remote_sales" />);
  fireEvent.change(screen.getByPlaceholderText(/Client \/ campaign/i), { target: { value: "Acme intro" } });
  fireEvent.click(screen.getByRole("button", { name: /Start Coaching/ }));
};
const MAY = /may have started\. Check your sessions before starting another/;

describe("Start panel: a start with no clear answer", () => {
  it("no answer says the session may have started, never try again", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    start();
    const line = await screen.findByRole("alert");
    expect(line.textContent).toMatch(MAY);
    expect(line.textContent).not.toMatch(/try again/i);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("a gateway page with no sentence says the same, never Couldn't start", async () => {
    serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    start();
    expect((await screen.findByRole("alert")).textContent).toMatch(MAY);
  });

  it("a refusal with a sentence shows that sentence", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Your plan has no sessions left." }), { status: 402 }));
    start();
    expect((await screen.findByRole("alert")).textContent).toBe("Your plan has no sessions left.");
  });

  it("an answer cut off on the way back says it started, never a raw program error", async () => {
    serve(async () => new Response("{}", { status: 200 }));
    start();
    const line = await screen.findByRole("alert");
    expect(line.textContent).toMatch(/started, but the answer was cut off/);
    expect(line.textContent).not.toMatch(/undefined|reading/);
  });

  it("a clean start opens the call", async () => {
    serve(async () => new Response(JSON.stringify({ session: { id: "s9" } }), { status: 200 }));
    start();
    await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/dashboard/remote-sales/calls/s9"));
  });

  it("may-have-started keeps the button off and opens the calls list (cross-exam round 29)", async () => {
    const seen = serve(async () => { throw new TypeError("Failed to fetch"); });
    start();
    await screen.findByText(MAY);
    expect(screen.getByRole("link", { name: "Open your sessions" }).getAttribute("href")).toBe("/dashboard/remote-sales/recordings");
    await vi.waitFor(() => expect((screen.getByRole("button", { name: /Start Coaching/ }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /Start Coaching/ }));
    expect(seen.posts).toBe(1);
  });

  it("on Sales Coach the line opens the sessions list", async () => {
    serve(async () => new Response("{}", { status: 200 }));
    render(<StartSessionPanel />);
    fireEvent.change(screen.getByPlaceholderText(/Client \/ campaign/i), { target: { value: "Acme intro" } });
    fireEvent.click(screen.getByRole("button", { name: /Start session/ }));
    await screen.findByText(/started, but the answer was cut off/);
    expect(screen.getByRole("link", { name: "Open your sessions" }).getAttribute("href")).toBe("/dashboard/sales-coach/sessions");
  });

  it("a refusal lets the rep start again", async () => {
    const seen = serve(async () => new Response(JSON.stringify({ error: "Your plan has no sessions left." }), { status: 402 }));
    start();
    await screen.findByText("Your plan has no sessions left.");
    expect(screen.queryByRole("link", { name: "Open your sessions" })).toBeNull();
    await vi.waitFor(() => expect((screen.getByRole("button", { name: /Start Coaching/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Start Coaching/ }));
    await vi.waitFor(() => expect(seen.posts).toBe(2));
  });
});

