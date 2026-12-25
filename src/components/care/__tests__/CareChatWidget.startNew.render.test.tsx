// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Review 2026-12-15: "Start a new conversation" asks in the widget's own dialog (the browser box read "elostate.com
 * says…" inside a client's site). The dialog must open ABOVE the chat panel — on a phone the panel fills the screen,
 * and a dialog under it made the button look dead. Cancel keeps the thread; confirming starts a fresh one.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({ useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {} }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";

const KEY = "elostate-care-session";
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
const layer = (el: Element) => Number(/\bz-\[(\d+)\]/.exec(el.className)?.[1] ?? /\bz-(\d+)\b/.exec(el.className)?.[1] ?? 0);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Care chat widget — start a new conversation", () => {
  it("asks above the chat panel; cancel keeps the thread, confirm clears it", async () => {
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    vi.stubGlobal("fetch", vi.fn(() => json({ messages: [] })));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    await screen.findByLabelText("Type your message");

    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toMatch(/Start a new conversation\?/);
    // The panel holding the button is the widget's fixed box; the dialog's overlay must sit above it, and outside it.
    const panel = screen.getByLabelText("Start a new conversation").closest('[class*="fixed"]')!;
    const overlay = dialog.parentElement!;
    expect(panel.contains(overlay)).toBe(false);
    expect(layer(overlay)).toBeGreaterThan(layer(panel));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(KEY)).not.toBeNull();

    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start new" }));
    });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("what the visitor typed and has not sent stays in the box through Start new (supervisor round 30)", async () => {
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    vi.stubGlobal("fetch", vi.fn(() => json({ messages: [] })));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "A new question" } });
    fireEvent.click(screen.getByLabelText("Start a new conversation"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start new" }));
    });
    expect(localStorage.getItem(KEY)).toBeNull();
    expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe("A new question");
  });
});
