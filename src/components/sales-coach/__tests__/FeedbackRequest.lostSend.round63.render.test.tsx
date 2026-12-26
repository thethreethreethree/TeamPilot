// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { FeedbackRequest } from "../FeedbackRequest";

/**
 * Cross-exam round 63 (mutations M36, M37): a request sent with no answer, or with its answer cut off, says it was sent,
 * and says words typed meanwhile are kept and not sent only while there are some.
 */
const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
const REQ = (message: string) => ({ id: "r1", createdAt: "2026-12-26T10:00:00Z", message, toNamedManager: true, open: true });
function stub(post: "lost" | "cutOff") {
  let release: (() => void) | null = null;
  let sent: string | null = null;
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") {
      sent = JSON.parse(String(init.body)).message ?? null;
      return new Promise((r, reject) => { release = () => (post === "lost" ? reject(new TypeError("network")) : r(json({}))); });
    }
    return json({ available: true, mine: true, requests: sent ? [REQ(sent)] : [], askable: [{ id: "mgr1", name: "Mo" }] });
  }));
  return () => release!;
}
async function sendTyping(post: "lost" | "cutOff", addWhileSending: boolean) {
  const release = stub(post);
  render(<FeedbackRequest sessionId="s1" />);
  fireEvent.click(await screen.findByRole("button", { name: /request feedback/i }));
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "The price part" } });
  fireEvent.click(screen.getByRole("button", { name: /send request/i }));
  if (addWhileSending) fireEvent.change(box, { target: { value: "The price part, and the close" } });
  await act(async () => { release()(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}

describe("FeedbackRequest: a send whose answer did not come back (cross-exam round 63)", () => {
  it("no answer, and the re-read finds it: it says it was sent", async () => {
    await sendTyping("lost", false);
    expect(screen.getByText("The server did not answer, but the request was sent.")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("no answer, words added meanwhile: only those are kept, and said to be", async () => {
    await sendTyping("lost", true);
    expect(screen.getByText("The server did not answer, but the request was sent. What you typed after pressing Send is kept here and was not sent.")).toBeTruthy();
    expect(screen.getByText(/kept here and not sent: “and the close”/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
    expect(screen.getByText("The server did not answer, but the request was sent.")).toBeTruthy();
  });
  it("an answer cut off, words added meanwhile: it says it was sent and the words are kept", async () => {
    await sendTyping("cutOff", true);
    expect(screen.getByText("Sent. What you typed after pressing Send is kept here and was not sent.")).toBeTruthy();
    expect(screen.getByText(/kept here and not sent: “and the close”/)).toBeTruthy();
  });
});
