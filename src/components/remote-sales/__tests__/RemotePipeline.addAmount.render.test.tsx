// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Adding a prospect (2026-12-15): an amount that is no number is said, not created as a $0 deal. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("adding a prospect with an amount", () => {
  it("letters are said and no deal is created; a real amount is sent", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ id: "new" });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByPlaceholderText(/Deal amount, e.g./), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/That amount isn.t a number/);
    await new Promise((r) => setTimeout(r, 0));
    expect(posts).toEqual([]);
    fireEvent.change(screen.getByPlaceholderText(/Deal amount, e.g./), { target: { value: "$1,500" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ name: "Acme", amount: 1500 });
  });
});
