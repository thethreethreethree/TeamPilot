// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** The deal amount (2026-12-15): text that reads as no number is said, not left in the box as if it were saved. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("p=p1") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const PROSPECT = { id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: 100, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-01T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () => {
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (url.startsWith("/api/coach/remote/prospects/p1") && init?.method === "POST") {
      posts.push(JSON.parse(init.body!));
      return json({ ok: true });
    }
    if (url.startsWith("/api/coach/remote/prospects/p1")) return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: 100, next_call_date: null, next_call_time: null }, calls: [], todos: [] });
    if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [PROSPECT], totals: { open: { count: 1, amount: 100 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
    return json({});
  }));
  render(<RemotePipeline />);
  return posts;
};

describe("deal amount", () => {
  it("an amount with separators is saved as its number", async () => {
    const posts = mount();
    const amount = await screen.findByLabelText("Deal amount");
    fireEvent.change(amount, { target: { value: "12,500.50" } });
    fireEvent.blur(amount);
    await waitFor(() => expect(posts).toContainEqual({ action: "set", kind: "amount", value: 12500.5 }));
  });
  it("text that is no number is said, and nothing is sent", async () => {
    const posts = mount();
    const amount = await screen.findByLabelText("Deal amount");
    fireEvent.change(amount, { target: { value: "1.2.3" } });
    fireEvent.blur(amount);
    expect((await screen.findByText(/That amount isn.t a number/)).textContent).toMatch(/12500/);
    fireEvent.change(amount, { target: { value: "abc" } });
    fireEvent.blur(amount);
    await new Promise((r) => setTimeout(r, 0));
    expect(posts.filter((x) => (x as { kind?: string }).kind === "amount")).toEqual([]);
  });
});
