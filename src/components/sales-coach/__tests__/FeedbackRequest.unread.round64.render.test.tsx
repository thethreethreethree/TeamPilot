// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";

/**
 * Cross-exam round 64: a request whose answer was cut off, and whose requests could not be read again, still says the
 * words typed after Send are kept and not sent while there are some (the sentence was overwritten), and not otherwise.
 */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
async function send(addWhileSending: boolean) {
  let release: (() => void) | null = null;
  let posted = false;
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string }) => {
    if (init?.method === "POST") {
      posted = true;
      return new Promise((r) => { release = () => r(json({})); });
    }
    if (posted) return json({ error: "down" }, 503);
    return json({ available: true, mine: true, requests: [], askable: [{ id: "mgr1", name: "Mo" }] });
  }));
  render(<FeedbackRequest sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "The price part" } });
  fireEvent.click(screen.getByRole("button", { name: /send request/i }));
  if (addWhileSending) fireEvent.change(box, { target: { value: "The price part, and the close" } });
  await act(async () => { release!(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

describe("FeedbackRequest: sent, and the requests not read again (cross-exam round 64)", () => {
  it("words added meanwhile: it says they are kept and not sent", async () => {
    await send(true);
    expect(screen.getByText("Sent. The requests could not be read again, so it is not shown yet. What you typed after pressing Send is kept here and was not sent.")).toBeTruthy();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("and the close");
  });
  it("nothing added: it says only that it was sent", async () => {
    await send(false);
    expect(screen.getByText("Sent. The requests could not be read again, so it is not shown yet.")).toBeTruthy();
  });
});
