// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { StatusView } from "../StatusView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const health = { backend: { supabase: { reachable: true } }, capabilities: { llmReady: true, email: false, webhooks: false }, build: { commit: "abc123" } };

describe("StatusView (F36.34)", () => {
  it("working parts, 'not switched on' parts, and nothing internal", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(health) })));
    const { container } = render(<StatusView />);
    expect(await screen.findByText("No problems detected")).toBeTruthy();
    expect(screen.queryByText("All systems working")).toBeNull();
    expect(screen.getAllByText("Not switched on")).toHaveLength(2);
    expect(container.textContent).not.toContain("abc123");
  });
  it("a failed check says so, never 'all working'", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    render(<StatusView />);
    expect(await screen.findByText(/couldn't check the status/)).toBeTruthy();
  });
  it("a failed check offers Check again, which reads the status once more in place", async () => {
    const f = vi.fn()
      .mockImplementationOnce(() => Promise.reject(new Error("offline")))
      .mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(health) }));
    vi.stubGlobal("fetch", f);
    render(<StatusView />);
    await screen.findByText(/couldn't check the status/);
    expect(screen.queryByText(/refresh/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("No problems detected")).toBeTruthy();
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[1]?.[0]).toBe("/api/health");
  });
  it("Check again says Checking… and cannot be pressed while it reads", async () => {
    let finish: (v: unknown) => void = () => {};
    const f = vi.fn()
      .mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(health) }))
      .mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    vi.stubGlobal("fetch", f);
    render(<StatusView />);
    await screen.findByText("No problems detected");
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    const busy = await screen.findByRole("button", { name: "Checking…" });
    fireEvent.click(busy);
    expect(f).toHaveBeenCalledTimes(2);
    finish({ ok: true, status: 200, json: () => Promise.resolve(health) });
    expect(await screen.findByRole("button", { name: "Check again" })).toBeTruthy();
  });
});
