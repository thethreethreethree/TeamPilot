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
    expect((await screen.findByText(/That amount isn.t a number/)).getAttribute("role")).toBe("alert");
    await new Promise((r) => setTimeout(r, 0));
    expect(posts).toEqual([]);
    fireEvent.change(screen.getByPlaceholderText(/Deal amount, e.g./), { target: { value: "$1,500" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ name: "Acme", amount: 1500 });
  });

describe("adding a prospect: double clicks and a partial save (review 2026-12-15)", () => {
  const list = () => json({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
  it("a double click creates one deal", async () => {
    let posts = 0;
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") {
        posts += 1;
        return new Promise((r) => { release = () => r({ ok: true, status: 200, json: () => Promise.resolve({ id: "new" }) }); });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return list();
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    const add = screen.getByRole("button", { name: "Add to pipeline" });
    fireEvent.click(add);
    fireEvent.click(add);
    release();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Add to pipeline" })).toBeNull());
    expect(posts).toBe(1);
  });

  it("a deal added without its account closes the form and keeps the warning", async () => {
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") {
        posts += 1;
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ id: "new", error: "The prospect was added, but its account couldn't be set. Set it from the prospect." }) });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return list();
      return json({});
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "Acme Inc" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to pipeline" }));
    expect(await screen.findByText(/its account couldn.t be set/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to pipeline" })).toBeNull();
    expect(posts).toBe(1);
  });
});
});
