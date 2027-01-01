// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/** Sibling of round 62's "a follow-up typed meanwhile stays": the deal panel's New to-do box (not changed by ceff8de28). */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("p=p1") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("sup64: deal panel New to-do due date", () => {
  it("the due date picked for the next to-do while the last one saved is wiped, its title kept", async () => {
    let release: (() => void) | null = null;
    const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) {
        if ((init?.method ?? "GET") === "POST") return new Promise((r) => { release = () => r(new Response(JSON.stringify({ ok: true }))); });
        return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [{ id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null }], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      return json({});
    }));
    render(<RemotePipeline />);
    const box = (await screen.findByLabelText("New to-do")) as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Send Acme the contract" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(release).not.toBeNull());
    // The box stays enabled while it saves: the rep types the next to-do.
    expect(box.disabled).toBe(false);
    fireEvent.change(box, { target: { value: "Book the security review" } });
    const due = screen.getByLabelText("Due date") as HTMLInputElement;
    fireEvent.change(due, { target: { value: "2027-01-15" } });
    expect(due.disabled).toBe(false);
    await act(async () => { release!(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(box.value).toBe("Book the security review");
    expect(due.value).toBe("2027-01-15");
  });
  function stub(team: Array<{ id: string; full_name: string }>) {
    let release: (() => void) | null = null;
    const posts: unknown[] = [];
    const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith("/api/coach/remote/prospects/p1")) {
        if ((init?.method ?? "GET") === "POST") {
          posts.push(JSON.parse(String(init?.body ?? "{}")));
          return new Promise((r) => { release = () => r(new Response(JSON.stringify({ ok: true }))); });
        }
        return json({ prospect: { id: "p1", name: "Acme", organization: null, status: "open", stage_label: null, amount: null, next_call_date: null }, calls: [], todos: [] });
      }
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [{ id: "p1", repId: "r", name: "Acme", organization: null, status: "open", stageLabel: null, source: null, amount: null, nextCallDate: null, nextCallTime: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-20T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null }], totals: { open: { count: 1, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" });
      if (url.includes("members") || url.includes("team")) return json({ members: team });
      return json({});
    }));
    return { release: () => release, posts };
  }

  it("the due date sent with a to-do is cleared once it is added (review round 64)", async () => {
    const h = stub([]);
    render(<RemotePipeline />);
    const box = (await screen.findByLabelText("New to-do")) as HTMLInputElement;
    const due = screen.getByLabelText("Due date") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "Send Acme the contract" } });
    fireEvent.change(due, { target: { value: "2027-01-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(h.release()).not.toBeNull());
    expect(h.posts[0]).toMatchObject({ action: "todo", due: "2027-01-10" });
    await act(async () => { h.release()!(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(due.value).toBe("");
  });

  it("a teammate picked for the next to-do while the last one saved is kept (review round 64)", async () => {
    const h = stub([{ id: "u2", full_name: "Dana Reyes" }]);
    render(<RemotePipeline />);
    const box = (await screen.findByLabelText("New to-do")) as HTMLInputElement;
    const who = screen.getByLabelText("To-do for") as HTMLSelectElement;
    fireEvent.focus(who);
    await screen.findByRole("option", { name: /Dana Reyes/ });
    fireEvent.change(box, { target: { value: "Send Acme the contract" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(h.release()).not.toBeNull());
    fireEvent.change(who, { target: { value: "u2" } });
    await act(async () => { h.release()!(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(who.value).toBe("u2");
  });
});
