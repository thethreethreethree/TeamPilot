// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { HiddenDetractors } from "../HiddenDetractors";

/** Hidden detractors on a deal (C-DEAL-70). Pinned: the rep's guess is sent; the answer shows with its cited moments; suppression is said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("HiddenDetractors", () => {
  it("sends the rep's guess and shows the cited answer", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ answer: "Lee [1] pushed back on price.", citations: [{ ref: 1, sessionId: "s1", seq: 3, atMs: 65_000 }] })));
    vi.stubGlobal("fetch", f);
    render(<HiddenDetractors dealId="d1" />);
    fireEvent.change(screen.getByRole("textbox", { name: "Who you think may be against this deal" }), { target: { value: "Lee" } });
    fireEvent.click(screen.getByRole("button", { name: /Look for hidden detractors/ }));
    expect(await screen.findByText(/pushed back on price/)).toBeTruthy();
    expect(screen.getByText("1:05")).toBeTruthy();
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(String(init.body))).toEqual({ guess: "Lee" });
  });
  it("a suppressed coach is said", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ answer: null, suppressed: true }))));
    render(<HiddenDetractors dealId="d1" />);
    fireEvent.click(screen.getByRole("button", { name: /Look for hidden detractors/ }));
    expect(await screen.findByText(/isn't answering on this account/)).toBeTruthy();
  });
});
