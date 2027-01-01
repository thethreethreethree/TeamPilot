// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ProtectionSettings } from "../ProtectionSettings";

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

/**
 * 0611 (Gong C-PLAT-19, 2027-01-02): "Every call's summary and next steps" goes to the CRM by itself, so a new address
 * starts with it unticked; ticking it sends it with the add. The panel says how to change an address's events.
 */
const WORDS = "Every call's summary and next steps, sent to your CRM by themselves about 10 minutes after they're written";
describe("Webhooks: automatic CRM sending is opt-in", () => {
  it("starts unticked and is left out of the add; the other events go", async () => {
    const posts: Array<{ events?: string[] }> = [];
    serve({ post: async (b) => (posts.push(b as { events?: string[] }), res(200, { ok: true })), list: async () => res(200, { configured: true, endpoints: [] }) });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    const auto = screen.getByLabelText(WORDS) as HTMLInputElement;
    expect(auto.checked).toBe(false);
    expect(screen.getByText(/An address already added keeps the events it was added with\. To change them, turn it off and add it again/)).toBeTruthy();
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.events).not.toContain("call.brief_ready");
    expect(posts[0]!.events).toContain("call.to_crm");
  });
  it("ticked, it is sent with the add, and a listed address names it in words", async () => {
    const posts: Array<{ events?: string[] }> = [];
    serve({
      post: async (b) => (posts.push(b as { events?: string[] }), res(200, { ok: true })),
      list: async (n) => res(200, { configured: true, endpoints: n === 1 ? [] : [{ ...EP, events: ["call.brief_ready"] }] }),
    });
    render(<ProtectionSettings />);
    await screen.findByLabelText("Add an address");
    fireEvent.click(screen.getByLabelText(WORDS));
    fireEvent.change(box(), { target: { value: EP.url } });
    fireEvent.click(addBtn());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.events).toContain("call.brief_ready");
    const region = screen.getByRole("region", { name: "Webhooks" });
    expect(await within(region).findAllByText(WORDS)).not.toHaveLength(0);
  });
});
