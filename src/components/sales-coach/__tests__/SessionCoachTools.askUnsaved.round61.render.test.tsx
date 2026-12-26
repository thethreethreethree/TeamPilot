// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

/** Review round 61: an Ask coach answer on a call whose best-effort save failed is marked, so the update waits. */
afterEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const askWith = async (out: Record<string, unknown>) => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (String(url).includes("/ask-coach")) return new Response(JSON.stringify({ answer: "Name the price earlier.", citations: [], ...out }));
    return new Response(JSON.stringify({ available: true, chats: [] }));
  }));
  render(<SessionCoachTools sessionId="s1" />);
  fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "How did I handle price?" } });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByText(/Name the price earlier/);
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
};

describe("Ask coach on a call: an answer saved nowhere", () => {
  it("is marked when the route says saved: false", async () => {
    await askWith({ chatId: "c1", saved: false });
    expect(hasUnsentTyping()).toBe(true);
  });
  it("is marked when the route names no chat", async () => {
    await askWith({ chatId: null });
    expect(hasUnsentTyping()).toBe(true);
  });
  it("is not marked when it was saved", async () => {
    await askWith({ chatId: "c1", saved: true });
    expect(hasUnsentTyping()).toBe(false);
  });
});
