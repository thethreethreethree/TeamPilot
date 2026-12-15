// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * Review 2026-12-15: the site-wide support chat is read by members of the public — on the marketing pages, often a
 * prospective client. A failed send printed "500 <error> — <detail> · recovery POST /conversations → ..." in its banner.
 * Pinned: the banner says one plain sentence, the diagnostics go to the console, and the message is back in the box.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("../voice/VoiceSurface", () => ({ VoiceSurface: () => null }));
vi.mock("../voice/useVoiceMode", () => ({ useVoiceMode: () => ({ active: false, start: () => {}, stop: () => {}, retryCall: () => {} }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../HandoffCard", () => ({ HandoffCard: () => null }));
Element.prototype.scrollIntoView = vi.fn();
import { CareChatWidget } from "../CareChatWidget";

const KEY = "elostate-care-session";
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("Care chat widget — a failed send", () => {
  it("shows the route's sentence, not its status or detail, and keeps the message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url === "/api/care/conversations" && init?.method === "POST") return json({ conversationId: "c1", sessionToken: "t1" });
      if (url.endsWith("/messages") && init?.method === "POST") return json({ error: "Our assistant is busy. Please try again.", detail: "pg: statement timeout in care_messages_insert" }, 500);
      return json({ messages: [] });
    }));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Do you serve Austin?" } });
    fireEvent.click(screen.getByLabelText("Send message"));
    const banner = await screen.findByRole("alert");
    expect(banner.textContent).toBe("Our assistant is busy. Please try again.");
    expect(banner.textContent).not.toMatch(/500|pg:|recovery|POST/);
    expect(box.value).toBe("Do you serve Austin?");
  });
  it("a failed upload is said in the banner a phone visitor sees, in a plain sentence (review 2026-12-15)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("/upload") && init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      return json({ messages: [] });
    }));
    const { container } = render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    await screen.findByLabelText("Type your message");
    const file = new File(["x"], "receipt.png", { type: "image/png" });
    fireEvent.change(container.ownerDocument.querySelector('input[type="file"]')!, { target: { files: [file] } });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't reach the server. Please try again.");
  });
});
