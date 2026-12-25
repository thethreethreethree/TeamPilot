// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

/**
 * Supervisor round 36 and cross-exam round 36 (D2) on webhooks: an address typed while Add was out was wiped; Add, Turn
 * off and Test that worked, followed by a failed list read, had their sentence replaced by "Couldn't refresh webhooks";
 * after a lost add, Add stayed live with the same address (a second endpoint), including while the read was out.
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

const box = () => screen.getByLabelText("Add an address") as HTMLInputElement;
const addBtn = () => screen.getByRole("button", { name: /Add webhook|Adding/ }) as HTMLButtonElement;

describe("Webhooks (round 36)", () => {
  it("an address typed while the add was out stays when it answers", async () => {
    let release: () => void = () => {};
    serve({
      post: async () => { await new Promise<void>((r) => { release = r; }); return res(200, { ok: true }); },
      list: async () => res(200, { configured: true, endpoints: [] }),
    });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    fireEvent.change(box(), { target: { value: "https://other.example.com/in" } });
    await act(async () => { release(); });
    expect(await screen.findByText(/^Added\./)).toBeTruthy();
    expect(box().value).toBe("https://other.example.com/in");
  });

  it("an add that worked, then a failed list read, still says it was added", async () => {
    serve({ post: async () => res(200, { ok: true }), list: async (n) => (n === 2 ? res(500, {}) : res(200, { configured: true, endpoints: n === 1 ? [] : [EP] })) });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    expect(await screen.findByText(/^Added\. The list could not be read again, so the new address is not shown yet\. Press Try again to read it, then send a test\./)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t refresh webhooks/)).toBeNull();
    // Sweep 2026-12-25: Try again reads the list in place and the line becomes the plain "Added".
    fireEvent.click(within(screen.getByRole("region", { name: "Webhooks" })).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/^Added\. Send a test to check your receiver/)).toBeTruthy();
  });

  it("Turn off that worked, then a failed list read, still says it was turned off", async () => {
    serve({ patch: async () => res(200, { ok: true }), list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [EP] }) : res(500, {})) });
    render(<ProtectionSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off…" }));
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText(/^Turned off\. Nothing more is sent to it, including retries\. The list could not be read again/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t refresh webhooks/)).toBeNull();
  });

  it("a test that was delivered, then a failed list read, keeps the test's result", async () => {
    serve({ post: async () => res(200, { ok: true, status: 200 }), list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [EP] }) : res(500, {})) });
    render(<ProtectionSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Send a test" }));
    expect(await screen.findByText(/^Test delivered \(200\)\. The list could not be read again/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t refresh webhooks/)).toBeNull();
  });

  // Sweep 2026-12-25: a read that worked and does not show it offers a deliberate "again anyway"; the only way out was to
  // change the address.
  it("no answer and not in the list read again: Add webhook again anyway sends it once more", async () => {
    const seen = serve({ post: async () => { throw new TypeError("Failed to fetch"); }, list: async () => res(200, { configured: true, endpoints: [] }) });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    expect(await screen.findByText(/so it was probably not added\. Press Add webhook again anyway to add it\./)).toBeTruthy();
    expect(addBtn().textContent).toBe("Add webhook again anyway");
    expect(addBtn().disabled).toBe(false);
    fireEvent.submit(addBtn().closest("form")!);
    await waitFor(() => expect(seen.posts).toBe(2));
  });

  it("no answer and a failed read: Add stays off and a press posts nothing", async () => {
    const seen = serve({ post: async () => { throw new TypeError("Failed to fetch"); }, list: async (n) => (n === 1 ? res(200, { configured: true, endpoints: [] }) : res(500, {})) });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    expect(await screen.findByText(/Add webhook waits until Try again reads it/)).toBeTruthy();
    expect(addBtn().disabled).toBe(true);
    fireEvent.submit(addBtn().closest("form")!);
    expect(seen.posts).toBe(1);
    fireEvent.change(box(), { target: { value: "https://hooks.example.com/in2" } });
    expect(addBtn().disabled).toBe(false);
  });

  it("while the list is read again after a lost add, Add stays off and a second press posts nothing", async () => {
    let releaseRead: () => void = () => {};
    const seen = serve({
      post: async () => { throw new TypeError("Failed to fetch"); },
      list: async (n) => {
        if (n === 2) await new Promise<void>((r) => { releaseRead = r; });
        return res(200, { configured: true, endpoints: [] });
      },
    });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    await waitFor(() => expect(seen.lists).toBe(2));
    expect(addBtn().disabled).toBe(true);
    await act(async () => { releaseRead(); });
    expect(await screen.findByText(/so it was probably not added/)).toBeTruthy();
    expect(seen.posts).toBe(1);
  });
});
