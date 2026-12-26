// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AskCalls, ASK_LOST_NONE, ASK_LOST_RUNNING, ASK_LOST_UNREAD, ASK_FOUND_UNCLEAR } from "../AskCalls";

/**
 * Gong builder 4 (C-AI-36): the contact's Ask sends the contact's record, and an Ask whose answer was lost is never
 * offered again before a read of the saved questions shows no answer landed — so one press pays for one answer.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const calls = [{ sessionId: "s1", label: "Call 1" }, { sessionId: "s2", label: "Call 2" }];
const Q = "What does Dana care about most?";
const CHAT = { id: "c9", title: Q, sessionIds: ["s1"], createdAt: "2026-12-26T00:00:00Z" };
type Serve = { post: () => Promise<Response>; saved: (n: number) => Response | Promise<Response>; turns?: () => Response };
function serve(o: Serve) {
  const st = { posts: [] as Array<Record<string, unknown>>, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST") {
      st.posts.push(JSON.parse(String(init.body)));
      return o.post();
    }
    if (url.startsWith("/api/coach/remote/ask?recent=1")) return o.saved(st.reads++);
    if (url.startsWith("/api/coach/remote/ask?sessionId=")) return o.turns ? o.turns() : new Response("{}", { status: 500 });
    return new Response("{}", { status: 404 });
  }));
  return st;
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const askBtn = () => screen.getByRole("button", { name: /^(Ask|Asking…)$/ }) as HTMLButtonElement;
function askIt() {
  render(<AskCalls title="Ask about Dana" calls={calls} contactId="11111111-1111-4111-8111-111111111111" />);
  fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: Q } });
  fireEvent.click(askBtn());
}

describe("AskCalls on a contact", () => {
  it("allowed: the contact's record goes with the question, and the box says so; a record not open to them is said", async () => {
    const st = serve({ post: async () => json({ answer: "Price [1].", citations: [], recordIncluded: false }), saved: () => json({ available: true, chats: [] }) });
    askIt();
    expect(screen.getByText(/and the contact's record/)).toBeTruthy();
    expect(await screen.findByText(/From the calls only: this contact's record isn't open to you/)).toBeTruthy();
    expect(st.posts[0]).toMatchObject({ question: Q, sessionIds: ["s1", "s2"], contactId: "11111111-1111-4111-8111-111111111111" });
  });
});

describe("AskCalls: a lost answer", () => {
  it("allowed: no answer, then a new saved question is read back and its answer shown — not asked again", async () => {
    const st = serve({
      post: async () => { throw new TypeError("Failed to fetch"); },
      // Before the press: none. After: the coach's saved copy.
      saved: (n) => json({ available: true, chats: n === 0 ? [] : [CHAT] }),
      turns: () => json({ available: true, chats: [{ id: "c9", turns: [{ role: "user", content: Q, citations: [] }, { role: "coach", content: "Uptime above all.", citations: [] }] }] }),
    });
    askIt();
    expect(await screen.findByText("Uptime above all.")).toBeTruthy();
    expect(st.posts).toHaveLength(1);
    expect(screen.queryByText(ASK_LOST_RUNNING)).toBeNull();
    // The found answer can be kept as a document, as any answer can.
    expect(screen.getByRole("button", { name: "Save as document" })).toBeTruthy();
  });
  it("an older saved copy when the list couldn't be read first is shown and said to maybe be an earlier one", async () => {
    serve({
      post: async () => { throw new TypeError("Failed to fetch"); },
      saved: (n) => (n === 0 ? json({}, 500) : json({ available: true, chats: [CHAT] })),
      turns: () => json({ available: true, chats: [{ id: "c9", turns: [{ role: "user", content: Q }, { role: "coach", content: "Uptime above all." }] }] }),
    });
    askIt();
    expect(await screen.findByText(ASK_FOUND_UNCLEAR)).toBeTruthy();
    expect(screen.getByText("Uptime above all.")).toBeTruthy();
  });
  it("refused: a failed read holds Ask behind a Try again that only reads, and says when it fails again", async () => {
    const st = serve({ post: async () => { throw new TypeError("Failed to fetch"); }, saved: (n) => (n === 0 ? json({ available: true, chats: [] }) : json({}, 500)) });
    askIt();
    expect(await screen.findByText(ASK_LOST_UNREAD)).toBeTruthy();
    expect(askBtn().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    expect(st.posts).toHaveLength(1);
    expect(st.reads).toBe(3);
    // A different question is not held.
    fireEvent.change(screen.getByPlaceholderText(/budget/), { target: { value: "Who decides?" } });
    expect(askBtn().disabled).toBe(false);
  });
  it("refused: nothing new before the route's two minutes holds Ask behind Check again; after them it frees Ask and says so", async () => {
    const t0 = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(t0);
    const st = serve({ post: async () => json({}, 503), saved: () => json({ available: true, chats: [] }) });
    askIt();
    expect(await screen.findByText(ASK_LOST_RUNNING)).toBeTruthy();
    expect(askBtn().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Nothing new yet\./)).toBeTruthy();
    expect(askBtn().disabled).toBe(true);
    now.mockReturnValue(t0 + 136_000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(ASK_LOST_NONE));
    expect(askBtn().disabled).toBe(false);
    expect(st.posts).toHaveLength(1);
  });
  it("refused: the route's busy answer (the same question already being answered) holds Ask with its sentence", async () => {
    const st = serve({ post: async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409), saved: () => json({ available: true, chats: [] }) });
    askIt();
    expect(await screen.findByText("This is still being worked on. Check again in a minute.")).toBeTruthy();
    expect(askBtn().disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(st.posts).toHaveLength(1);
  });
  it("a refusal with a sentence is a plain failure: said, and Ask is free", async () => {
    serve({ post: async () => json({ error: "One of these calls isn't available to you." }, 404), saved: () => json({ available: true, chats: [] }) });
    askIt();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("One of these calls isn't available to you."));
    expect(askBtn().disabled).toBe(false);
  });
});
