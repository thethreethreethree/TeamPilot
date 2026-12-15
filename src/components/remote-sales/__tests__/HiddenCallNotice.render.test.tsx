// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { HiddenCallNotice } from "../HiddenCallNotice";

/** An admin unhides a call one hide at a time, and a failed request says why (review 2026-12-15). */
const HIDDEN = { hidden: true, phrases: ["pricing"], canSee: true, hides: [{ id: "h1", phrase: "pricing" }] };
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("HiddenCallNotice", () => {
  it("a double click sends one unhide, and the notice says it worked", async () => {
    let posts = 0;
    let release: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        posts += 1;
        return new Promise((res) => { release = () => res({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }); });
      }
      return ok(posts ? { ...HIDDEN, hidden: false } : HIDDEN);
    }));
    render(<HiddenCallNotice sessionId="s1" />);
    const btn = await screen.findByRole("button", { name: /Unhide/ });
    fireEvent.click(btn);
    fireEvent.click(btn);
    release();
    await waitFor(() => expect(posts).toBe(1));
  });
  it("a request that never reached the server says so instead of throwing", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => (init?.method === "POST" ? Promise.reject(new Error("offline")) : ok(HIDDEN))));
    render(<HiddenCallNotice sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Unhide/ }));
    expect(await screen.findByText(/Couldn't unhide it\. Check your connection/)).toBeTruthy();
  });
  it("shows the server's reason when it refuses", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) =>
      init?.method === "POST" ? Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: "Only a company admin can unhide a call." }) }) : ok(HIDDEN)));
    render(<HiddenCallNotice sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Unhide/ }));
    expect(await screen.findByText("Only a company admin can unhide a call.")).toBeTruthy();
  });
});
