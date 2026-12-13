// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { CallPipelineLink } from "../CallPipelineLink";

/**
 * C-PLAT-17. Pinned: the suggested deal is pre-selected with its reason, nothing is added until the rep presses Add,
 * picking another deal drops the reason, and the request carries the rep's time-zone offset.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CallPipelineLink suggestion", () => {
  it("pre-selects the suggested deal, says why, and adds only on the rep's press", async () => {
    const calls: Array<{ url: string; body?: unknown }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify({ remote: true, live: false, isOwner: true, label: "Betty – Acme", prospect: null, options: [{ id: "p1", name: "Acme", organization: null }, { id: "p2", name: "Zed", organization: null }], suggested: { id: "p1", why: ["name", "next_call"] } }));
    }));
    render(<CallPipelineLink sessionId="s1" />);
    const select = (await screen.findByLabelText("Prospect for this call")) as HTMLSelectElement;
    expect(select.value).toBe("p1");
    expect(screen.getByText("Suggested: the call's name matches the deal and the deal's next call was booked for this day. Check it, then add.")).toBeTruthy();
    expect(calls[0]!.url).toMatch(/pipeline-link\?tz=-?\d+$/);
    expect(calls.some((c) => c.body)).toBe(false);
    fireEvent.change(select, { target: { value: "p2" } });
    expect(screen.queryByText(/^Suggested:/)).toBeNull();
    fireEvent.change(select, { target: { value: "p1" } });
    fireEvent.click(screen.getByRole("button", { name: /Add to pipeline/ }));
    await waitFor(() => expect(calls.find((c) => c.body)).toEqual({ url: "/api/coach/remote/prospects/p1", body: { action: "link", sessionId: "s1" } }));
  });
  it("no suggestion: nothing pre-selected, no reason", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ remote: true, live: false, isOwner: true, label: "x", prospect: null, options: [{ id: "p1", name: "Acme", organization: null }], suggested: null }))));
    render(<CallPipelineLink sessionId="s1" />);
    expect(((await screen.findByLabelText("Prospect for this call")) as HTMLSelectElement).value).toBe("");
    expect(screen.queryByText(/^Suggested:/)).toBeNull();
  });
});
