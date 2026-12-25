// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Sweep 2026-12-25 (review round 40) on webhooks: a Try again whose read fails again changes the sentence, so a screen
 * reader hears it; the held add line goes once the address changes; a new action clears a stale Try again; two presses
 * of Try again before the re-render read once.
 */
const fetchMock = vi.fn();
const res = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const EP = { id: "e1", url: "https://hooks.example.com/in", events: ["session.scored"], active: true, createdAt: "2026-12-01T00:00:00Z", last: null };

type Hooks = { post?: (body: { action?: string }) => Promise<Response>; patch?: () => Promise<Response>; list: (n: number) => Promise<Response> };
function serve(h: Hooks) {
  const seen = { lists: 0, posts: 0 };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/webhooks") && init?.method === "POST") { seen.posts += 1; return h.post!(JSON.parse(String(init.body))); }
    if (u.includes("/webhooks") && init?.method === "PATCH") return h.patch!();
    if (u.includes("/webhooks")) { seen.lists += 1; return h.list(seen.lists); }
    if (u.includes("/settings/retention")) return res(200, { isDefault: true, defaultKeep: 20, defaultDays: 90, min: 1, max: 1000, canManage: true, keepLastPerRep: null });
    if (u.includes("/audit")) return res(200, { rows: [], more: false });
    if (u.includes("/vocabulary")) return res(200, { terms: [], canManage: false });
    if (u.includes("/erasure")) return res(200, { unfinished: [] });
    return res(200, {});
  });
  return seen;
}
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", fetchMock); });
afterEach(cleanup);

const panel = () => screen.getByRole("region", { name: "Webhooks" });
const box = () => screen.getByLabelText("Add an address") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: /Add webhook|Adding/ }) as HTMLButtonElement;
const STILL = /It still did not load\.$/;
const FAILED_ADD = /may have been added, and the list could not be read again\. Add webhook waits until Try again reads it, because a second endpoint would get every event twice\./;

async function lostAdd(seen: { lists: number }) {
  render(<ProtectionSettings />);
  await screen.findByLabelText("Add an address");
  fireEvent.change(box(), { target: { value: EP.url } });
  fireEvent.click(addBtn());
  await within(panel()).findByText(FAILED_ADD);
  return seen;
}

describe("Webhooks (round 40)", () => {
  it("a lost add whose Try again fails again says it still did not load, and keeps Try again", async () => {
    const seen = serve({ post: async () => { throw new TypeError("Failed to fetch"); }, list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [] }) : res(500, {})) });
    await lostAdd(seen);
    await act(async () => { fireEvent.click(within(panel()).getByRole("button", { name: "Try again" })); });
    const line = within(panel()).getByText(FAILED_ADD);
    expect(line.textContent?.replace(/\s*(Try again|Reading…)$/, "")).toMatch(STILL);
    expect(within(panel()).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(addBtn().disabled).toBe(true);
  });

  it("the held add line goes once the address changes, with its Try again, and comes back if the address is typed back", async () => {
    const seen = serve({ post: async () => { throw new TypeError("Failed to fetch"); }, list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [] }) : res(500, {})) });
    await lostAdd(seen);
    fireEvent.change(box(), { target: { value: "https://other.example.com/in" } });
    expect(within(panel()).queryByText(FAILED_ADD)).toBeNull();
    expect(within(panel()).queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.change(box(), { target: { value: EP.url } });
    expect(within(panel()).getByText(FAILED_ADD)).toBeTruthy();
  });

  it("an add that worked, then two failed reads: the line says it still did not load", async () => {
    serve({ post: async () => res(200, { ok: true }), list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [] }) : res(500, {})) });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    await within(panel()).findByText(/^Added\. The list could not be read again/);
    await act(async () => { fireEvent.click(within(panel()).getByRole("button", { name: "Try again" })); });
    expect(within(panel()).getByText(/^Added\. The list could not be read again/).textContent?.replace(/\s*Try again$/, "")).toMatch(STILL);
  });

  it("Turn off that worked, then two failed reads: the line says it still did not load", async () => {
    serve({ patch: async () => res(200, { ok: true }), list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [EP] }) : res(500, {})) });
    render(<ProtectionSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off…" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await within(panel()).findByText(/^Turned off\..*The list could not be read again/);
    await act(async () => { fireEvent.click(within(panel()).getByRole("button", { name: "Try again" })); });
    expect(within(panel()).getByText(/^Turned off\..*The list could not be read again/).textContent?.replace(/\s*Try again$/, "")).toMatch(STILL);
  });

  it("a new action clears a stale Try again", async () => {
    serve({
      patch: async () => res(200, { ok: true }),
      post: async () => res(200, { ok: true, status: 200 }),
      list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [EP] }) : res(500, {})),
    });
    render(<ProtectionSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off…" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await within(panel()).findByText(/^Turned off\./);
    expect(within(panel()).getByRole("button", { name: "Try again" })).toBeTruthy();
    // The endpoint still shows as on (the list was not read again), so a test can be sent: its own line has no Try again.
    fireEvent.click(within(panel()).getByRole("button", { name: "Send a test" }));
    await within(panel()).findByText(/^Test delivered \(200\)\./);
    expect(within(panel()).queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("two presses of Try again before the re-render read the list once", async () => {
    let lists = 0;
    let hold: (r: Response) => void = () => {};
    serve({
      post: async () => { throw new TypeError("Failed to fetch"); },
      list: (n) => {
        lists = n;
        if (n === 1) return Promise.resolve(res(200, { configured: true, endpoints: [] }));
        if (n === 2) return Promise.resolve(res(500, {}));
        return new Promise<Response>((r) => { hold = r; });
      },
    });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    await within(panel()).findByText(FAILED_ADD);
    const btn = within(panel()).getByRole("button", { name: "Try again" });
    await act(async () => { btn.click(); btn.click(); });
    expect(lists).toBe(3);
    await act(async () => { hold(res(200, { configured: true, endpoints: [] })); });
  });
});
