// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ApiKeysPanel } from "../ApiKeysPanel";
import { API_REFERENCE } from "@/lib/api/apiReference";

/**
 * Protection → API keys (0378). Pinned: a new key is shown once, with the scopes asked for; revoking asks first (it
 * can't be undone); a non-admin (403) sees no panel; a failed read says so.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const KEY = { id: "k1", name: "Warehouse", prefix: "els_abc123", scopes: ["read"], createdAt: "2026-11-27T00:00:00Z", revokedAt: null, requests24h: 3, lastUsedAt: null };
function serve(status = 200, usage: unknown = { days: 7, lines: [], partial: false }, keys: unknown[] = [KEY]) {
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).endsWith("/usage")) return usage === "fail" ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(usage));
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(b);
      return new Response(JSON.stringify(b.revoke ? { ok: true } : { key: "els_THE_SECRET_KEY_SHOWN_ONCE" }));
    }
    return new Response(JSON.stringify({ keys }), { status });
  }));
  return posts;
}

describe("ApiKeysPanel", () => {
  it("a key whose maker left the team says it stopped, not that it is in use (review 2026-12-14)", async () => {
    serve(200, undefined, [{ ...KEY, makerLeft: true }]);
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/stopped: the person who made it is no longer on the team/)).toBeTruthy();
    expect(screen.queryByText(/requests? in 24 h/)).toBeNull();
  });
  it("a new key is shown once, with MCP when asked", async () => {
    const posts = serve();
    render(<ApiKeysPanel />);
    fireEvent.change(await screen.findByLabelText("Key name"), { target: { value: "Claude" } });
    fireEvent.click(screen.getByLabelText(/Also for AI assistants/));
    fireEvent.click(screen.getByRole("button", { name: "Make a key" }));
    expect(await screen.findByText("els_THE_SECRET_KEY_SHOWN_ONCE")).toBeTruthy();
    expect(posts[0]).toEqual({ name: "Claude", scopes: ["read", "mcp"] });
    fireEvent.click(screen.getByRole("button", { name: /saved it/ }));
    expect(screen.queryByText("els_THE_SECRET_KEY_SHOWN_ONCE")).toBeNull();
  });
  it("revoking asks first; 'Keep it' sends nothing", async () => {
    const posts = serve();
    render(<ApiKeysPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke…" }));
    expect(screen.getByText(/stops working now/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Revoke…" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(posts).toEqual([{ revoke: "k1" }]));
  });
  it("not an admin: no panel; a failed read says so", async () => {
    serve(403);
    const { container } = render(<ApiKeysPanel />);
    await waitFor(() => expect(container.textContent).toBe(""));
    cleanup();
    serve(500);
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/Couldn.t load API keys/)).toBeTruthy();
  });
  it("usage (E7): the week by key and route, partial said aloud; a failed read says so", async () => {
    serve(200, { days: 7, lines: [{ keyId: "k1", route: "/api/v1/deals", requests: 1200, errors: 4, limited: 2 }], partial: true });
    render(<ApiKeysPanel />);
    expect(await screen.findByText("Usage, last 7 days")).toBeTruthy();
    expect(screen.getByText("/api/v1/deals")).toBeTruthy();
    expect(screen.getByText((1200).toLocaleString())).toBeTruthy();
    expect(screen.getByText(/newest 50,000 requests only/)).toBeTruthy();
    cleanup();
    serve(200, "fail");
    render(<ApiKeysPanel />);
    expect(await screen.findByText(/Couldn.t load API usage/)).toBeTruthy();
  });
  it("trusted addresses (E15) are sent with a new key and shown on it", async () => {
    const posts = serve();
    render(<ApiKeysPanel />);
    fireEvent.change(await screen.findByLabelText("Key name"), { target: { value: "Warehouse" } });
    fireEvent.change(screen.getByLabelText("Trusted addresses"), { target: { value: "203.0.113.7, 198.51.100.0/24" } });
    fireEvent.click(screen.getByRole("button", { name: "Make a key" }));
    await waitFor(() => expect(posts[0]).toEqual({ name: "Warehouse", scopes: ["read"], allowedIps: ["203.0.113.7", "198.51.100.0/24"] }));
  });
  it("says when to use a key and when to download (E17; F34.3)", async () => {
    serve();
    render(<ApiKeysPanel />);
    expect((await screen.findByText(/API or download\?/)).closest("p")?.textContent).toMatch(/data warehouse.*Download CSV on the pipeline.s Forecast view/);
    // Sources left the screen on 2026-12-01 (69f5060a): the note must never send anyone there again.
    expect((await screen.findByText(/API or download\?/)).closest("p")?.textContent).not.toMatch(/Sources/);
  });
  it("the API reference (F34.2) lists every endpoint with its key and filters; a non-admin never sees it", async () => {
    serve();
    render(<ApiKeysPanel />);
    const table = await screen.findByLabelText("API reference");
    const rows = [...table.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows.length).toBe(API_REFERENCE.length);
    expect(rows.find((r) => r.startsWith("GET /api/v1/calls/{id}"))).toMatch(/404/);
    expect(rows.find((r) => r.startsWith("POST /api/v1/calls"))).toMatch(/also uploads/);
    expect(rows.find((r) => r.startsWith("GET /api/v1/calls") && r.includes("since"))).toBeTruthy();
    cleanup();
    serve(403);
    const { container } = render(<ApiKeysPanel />);
    await waitFor(() => expect(container.textContent).toBe("")); // the 403 has landed: the whole panel is gone
    expect(screen.queryByLabelText("API reference")).toBeNull();
  });
  it("a double click on Make a key makes one key, not two (audit 2026-12-15)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).endsWith("/usage")) return new Response(JSON.stringify({ days: 7, lines: [], partial: false }));
      if (init?.method === "POST") {
        posts += 1;
        await gate;
        return new Response(JSON.stringify({ key: "els_ONE" }));
      }
      return new Response(JSON.stringify({ keys: [KEY] }));
    }));
    render(<ApiKeysPanel />);
    fireEvent.change(await screen.findByLabelText("Key name"), { target: { value: "Claude" } });
    const make = screen.getByRole("button", { name: "Make a key" });
    fireEvent.click(make);
    fireEvent.click(make);
    expect(posts).toBe(1);
    expect((make as HTMLButtonElement).disabled).toBe(true);
    release();
    expect(await screen.findByText("els_ONE")).toBeTruthy();
    expect(posts).toBe(1);
  });

  it("a failed first read offers Try again, which shows the keys when it reads (2026-12-24 sweep)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/usage")) return new Response(JSON.stringify({ days: 7, lines: [], partial: false }));
      return ++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ keys: [KEY] }));
    }));
    render(<ApiKeysPanel />);
    await screen.findByText(/Couldn.t load API keys/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Warehouse")).toBeTruthy();
  });
  it("a refresh after making a key that fails keeps the keys and says they may be out of date (2026-12-24 sweep)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).endsWith("/usage")) return new Response(JSON.stringify({ days: 7, lines: [], partial: false }));
      if (init?.method === "POST") return new Response(JSON.stringify({ key: "els_THE_SECRET_KEY_SHOWN_ONCE" }));
      return ++reads === 1 ? new Response(JSON.stringify({ keys: [KEY] })) : new Response("{}", { status: 500 });
    }));
    render(<ApiKeysPanel />);
    await screen.findByText("Warehouse");
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "Dialer" } });
    fireEvent.click(screen.getByRole("button", { name: "Make a key" }));
    expect(await screen.findByText(/Couldn.t refresh the API keys\. What is shown is from the last load/)).toBeTruthy();
    expect(screen.getByText("Warehouse")).toBeTruthy();
  });
});
