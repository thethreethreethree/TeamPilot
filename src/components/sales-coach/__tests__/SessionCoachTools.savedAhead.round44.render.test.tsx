// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { SessionCoachTools } from "../SessionCoachTools";

/**
 * Review round 44, survivor L23. A question asked again in a saved chat, whose answer was lost, is judged against the
 * question-and-answer pairs known before the press: the more of the screen's and the saved chat's. When the saved chat
 * is ahead of the screen (the same question was answered again in another tab, read in by an earlier read), its count
 * is the one that counts, so an answer that was already there is never taken for this press's.
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
// A 2xx whose body was cut off: the function answered, so a read is trusted at once. A 504 is held until its run claim goes
// stale (review round 48); this file is about the pairs, not the clock.
const cutOff = () => new Response("", { status: 200 });
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const askButton = () => screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement;
const user = (content: string) => ({ role: "user", content, citations: [] });
const coach = (content: string) => ({ role: "coach", content, citations: [] });

const Q = "Why did they stall on price?";
const A = "They wanted a smaller first order.";
const X = "What did they say about timing?";

describe("Ask Coach: a saved chat ahead of the screen", () => {
  it("the same question asked again, answer lost: the saved chat's own earlier answer is not taken as this press's", async () => {
    let chats = [{ id: "c1", title: Q, turns: [user(Q), coach(A)] }];
    let asks = 0;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        asks += 1;
        // The first press (another question) lands nothing, but by its read the chat holds Q answered twice (another tab).
        if (asks === 1) chats = [{ id: "c1", title: Q, turns: [user(Q), coach(A), user(Q), coach(A)] }];
        return cutOff();
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.click(await screen.findByRole("button", { name: Q }));
    await screen.findByText(new RegExp(`You: ${Q.replace("?", "\\?")}`));
    // Another question first: its answer is lost and not found, so the screen stays as it was, behind the saved chat.
    fireEvent.change(box(), { target: { value: X } });
    fireEvent.click(askButton());
    await screen.findByText(/nothing was saved\. Your question is still in the box/);
    expect(screen.getAllByText(`You: ${Q}`)).toHaveLength(1);
    // Now Q again. The read shows Q answered twice, as before this press: nothing new, so it is not taken as answered.
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    await waitFor(() => expect(asks).toBe(2));
    await screen.findByText(/nothing was saved\. Your question is still in the box/);
    expect(box().value).toBe(Q);
    expect(screen.getAllByText(`You: ${Q}`)).toHaveLength(1);
    expect(askButton().disabled).toBe(false);
  });

  it("the same question asked again, answer lost and saved: the new pair is found and shown, asked once", async () => {
    let chats = [{ id: "c1", title: Q, turns: [user(Q), coach(A)] }];
    let asks = 0;
    const f = vi.fn(async (url: string) => {
      if (String(url).includes("/ask-coach")) {
        asks += 1;
        chats = asks === 1
          ? [{ id: "c1", title: Q, turns: [user(Q), coach(A), user(Q), coach(A)] }]
          : [{ id: "c1", title: Q, turns: [user(Q), coach(A), user(Q), coach(A), user(Q), coach(A)] }];
        return cutOff();
      }
      if (String(url).includes("/api/coach/remote/ask")) return ok({ available: true, chats });
      return ok({});
    });
    vi.stubGlobal("fetch", f);
    render(<SessionCoachTools sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Ask coach" }));
    fireEvent.click(await screen.findByRole("button", { name: Q }));
    fireEvent.change(box(), { target: { value: X } });
    fireEvent.click(askButton());
    await screen.findByText(/nothing was saved\. Your question is still in the box/);
    fireEvent.change(box(), { target: { value: Q } });
    fireEvent.click(askButton());
    await waitFor(() => expect(screen.getAllByText(`You: ${Q}`)).toHaveLength(3));
    expect(box().value).toBe("");
    expect(screen.queryByText(/nothing was saved/)).toBeNull();
    expect(asks).toBe(2);
  });
});
