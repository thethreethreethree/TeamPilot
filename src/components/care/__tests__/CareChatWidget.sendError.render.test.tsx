// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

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

  // Supervisor round 27: a gateway page after the message was saved put the words back, and the visitor sent twice.
  function serveUnanswered(post: () => Promise<Response>, keptAfter: boolean | "fail", earlier = 0) {
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    const said = { id: "old", authorType: "customer", body: "Do you serve Austin?", createdAt: "2026-12-23T00:00:00Z" };
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/messages") && init?.method === "POST") { posted += 1; return post(); }
      if (url.endsWith("/messages")) {
        if (posted && keptAfter === "fail") return Promise.reject(new TypeError("Failed to fetch"));
        const list = Array.from({ length: earlier }, (_, i) => ({ ...said, id: `old${i}` }));
        if (posted && keptAfter === true) list.push({ ...said, id: "new", createdAt: "2026-12-24T00:00:00Z" });
        return json({ messages: list });
      }
      return json({});
    }));
    return () => posted;
  }
  async function sendAustin() {
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Do you serve Austin?" } });
    fireEvent.click(screen.getByLabelText("Send message"));
    return box;
  }

  it("a gateway page after the message was kept leaves it in the thread and the box empty", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const posted = serveUnanswered(() => Promise.resolve(new Response("<html>", { status: 504 })), true);
    const box = await sendAustin();
    await waitFor(() => expect(posted()).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box.value).toBe("");
    expect(screen.getAllByText("Do you serve Austin?").length).toBeGreaterThan(0);
  });

  it("the same words said earlier do not count as this message kept", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serveUnanswered(() => Promise.resolve(new Response("<html>", { status: 504 })), false, 1);
    const box = await sendAustin();
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't send. Please try again.");
    expect(box.value).toBe("Do you serve Austin?");
  });

  it("no answer and an unreadable thread says it may have been sent, and keeps the words", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    serveUnanswered(() => Promise.reject(new TypeError("Failed to fetch")), "fail");
    const box = await sendAustin();
    // Sweep 2026-12-25: Send waits behind Try again, never "change it".
    expect(await screen.findByText("The server did not answer, so this message may have posted, and the conversation could not be read to check. Send waits until Try again reads it, so it is not sent twice.")).toBeTruthy();
    expect(box.value).toBe("Do you serve Austin?");
  });

  // 2026-12-24: the message was saved but the answer was cut off. Before, it read as "Couldn't reach the server", the
  // message left the thread and the words went back in the box, so the visitor sent them twice.
  it("a send whose answer is cut off keeps the message and says nothing failed", async () => {
    localStorage.setItem(KEY, JSON.stringify({ conversationId: "c1", sessionToken: "t1" }));
    let posted = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.endsWith("/messages") && init?.method === "POST") {
        posted = true;
        return Promise.resolve(new Response("{\"messages\": [", { status: 200 }));
      }
      if (url.endsWith("/messages")) {
        return json({ messages: posted ? [{ id: "m1", authorType: "customer", body: "Do you serve Austin?", createdAt: "2026-12-24T00:00:00Z" }] : [] });
      }
      return json({});
    }));
    render(<CareChatWidget />);
    fireEvent.click(screen.getByLabelText("Open support chat"));
    const box = (await screen.findByLabelText("Type your message")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Do you serve Austin?" } });
    fireEvent.click(screen.getByLabelText("Send message"));
    await waitFor(() => expect(posted).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(box.value).toBe("");
    expect(screen.getAllByText("Do you serve Austin?").length).toBeGreaterThan(0);
  });
});

