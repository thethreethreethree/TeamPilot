// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";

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
async function typeWhileSending() {
  const release = stub();
  render(<FeedbackRequest sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "The price part" } });
  fireEvent.click(screen.getByRole("button", { name: /send request/i }));
  fireEvent.change(box, { target: { value: "The price part, and the close at 6:20" } });
  await act(async () => { release()(); });
}

describe("cx63: FeedbackRequest words typed while it sent", () => {
  it("F4a: after Clear it, no line still says words are kept here", async () => {
    await typeWhileSending();
    fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
    // Nothing is kept any more: a status line saying "is kept here and was not sent" is now untrue.
    expect(screen.queryByText(/kept here/)).toBeNull();
  });
  it("F4b: the words that WERE sent are not presented as typed after Send and not sent", async () => {
    await typeWhileSending();
    // "The price part" went to the manager (it is shown as "Your note"). The kept line must not claim it was typed after
    // Send and not sent.
    expect(screen.getByText(/Your note: “The price part”/)).toBeTruthy();
    expect(screen.queryByText(/Typed after pressing Send, kept here and not sent: “The price part/)).toBeNull();
  });
});
