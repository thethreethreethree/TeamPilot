// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RepFeaturesPanel } from "../RepFeaturesPanel";

/** What reps see (0497): an admin ticks a feature and the server's answer is shown; a non-admin can't change it. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RepFeaturesPanel", () => {
  it("an admin shows a hidden feature to reps; the saved set is sent", async () => {
    const calls: Array<{ method?: string; body?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string; body?: string }) => {
      calls.push(init ?? {});
      if (init?.method === "PUT") return new Response(JSON.stringify({ shown: JSON.parse(init.body!).shown }));
      return new Response(JSON.stringify({ shown: ["search"], canManage: true }));
    }));
    render(<RepFeaturesPanel />);
    const accounts = (await screen.findByLabelText("Accounts and contacts")) as HTMLInputElement;
    expect(accounts.checked).toBe(false);
    expect((screen.getByLabelText("Search calls") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(accounts);
    await waitFor(() => expect((screen.getByLabelText("Accounts and contacts") as HTMLInputElement).checked).toBe(true));
    expect(JSON.parse(calls.find((c) => c.method === "PUT")!.body!)).toEqual({ shown: ["search", "accounts"] });
    expect(screen.getByRole("status").textContent).toMatch(/Saved/);
  });
  it("a non-admin sees the setting but can't change it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ shown: [], canManage: false }))));
    render(<RepFeaturesPanel />);
    expect(((await screen.findByLabelText("Engage (email flows)")) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Only a company admin/)).toBeTruthy();
  });
  it("a failed load says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<RepFeaturesPanel />);
    expect(await screen.findByText(/Couldn.t load this setting/)).toBeTruthy();
  });
});
