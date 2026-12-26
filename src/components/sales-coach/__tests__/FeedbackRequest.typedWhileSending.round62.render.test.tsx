// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

/** Supervisor round 62: words typed while a feedback request is sent are not wiped with the note that was sent. */
const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
function stub() {
  let release: (() => void) | null = null;
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      const message = JSON.parse(String(init.body)).message ?? null;
      return new Promise((r) => { release = () => r(json({ request: { id: "r1", createdAt: "2026-12-26T10:00:00Z", message, toNamedManager: true, open: true } })); });
    }
    return json({ available: true, mine: true, requests: [], askable: [{ id: "mgr1", name: "Mo" }] });
  }));
  return () => release!;
}

describe("FeedbackRequest: typing while it sends (supervisor round 62)", () => {
  it("keeps words added while the request was sent on screen, says they were not sent, and Clear it drops them", async () => {
    const release = stub();
    render(<FeedbackRequest sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "The price part" } });
    fireEvent.click(screen.getByRole("button", { name: /send request/i }));
    fireEvent.change(box, { target: { value: "The price part, and the close at 6:20" } });
    await act(async () => { release()(); });
    expect(screen.getByText(/Typed after pressing Send, kept here and not sent: “The price part, and the close at 6:20”/)).toBeTruthy();
    expect(screen.getByText(/What you typed after pressing Send is kept here and was not sent/)).toBeTruthy();
    expect(hasUnsentTyping()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
    expect(screen.queryByText(/kept here and not sent/)).toBeNull();
    expect(hasUnsentTyping()).toBe(false);
  });
  it("a box still holding the note sent is cleared and the form closes", async () => {
    const release = stub();
    render(<FeedbackRequest sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "The price part" } });
    fireEvent.click(screen.getByRole("button", { name: /send request/i }));
    await act(async () => { release()(); });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(/kept here/)).toBeNull();
  });
});
