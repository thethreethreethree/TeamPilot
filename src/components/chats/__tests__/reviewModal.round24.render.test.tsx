// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

/**
 * Supervisor round 24: the chat page builds the review's contextPayload afresh on every render and re-renders on its
 * 5-second refresh. The modal re-ran the paid analysis on each one and wiped the follow-up conversation.
 */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const analysis = (rev: string) => ({
  response: {
    classification: "needs_work",
    needsImprovement: true,
    improvement: {
      suggestedRevision: rev,
      principleCited: { name: "Ask, don't tell", book: "A book", sectionRef: "1" },
      whyContext: "Context.",
      whySentence: "Why.",
    },
    conversationStarters: ["Why Friday?"],
  },
});
const PH = "Ask me anything about this message…";
const payload = () => ({ recentThread: [{ author: "Sam", body: "Move the launch.", timestamp: "" }], topic: { title: "Launch" } });

describe("review of a sent message: a page refresh does not re-run the analysis", () => {
  it("re-renders with a new payload object make one analysis, and the answered follow-up stays", async () => {
    const f = vi.fn(async (u: string) =>
      String(u).endsWith("/analyze")
        ? new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 })
        : new Response(JSON.stringify({ response: { reply: "It reads as firm, not rude.", conversationStarters: [] } }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText("It reads as firm, not rude.")).toBeTruthy();
    // Two 5-second refreshes of the chat page: the same message, a new payload object each time.
    rerender(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    rerender(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(f.mock.calls.filter(([u]) => String(u).endsWith("/analyze"))).toHaveLength(1);
    expect(screen.getByText("It reads as firm, not rude.")).toBeTruthy();
  });

  it("a follow-up sends the newest payload the page passed", async () => {
    const f = vi.fn(async (u: string, _init?: RequestInit) =>
      String(u).endsWith("/analyze")
        ? new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 })
        : new Response(JSON.stringify({ response: { reply: "Fine.", conversationStarters: [] } }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    rerender(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{ ...payload(), topic: { title: "Launch v2" } }} onClose={() => {}} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    const follow = f.mock.calls.find(([u]) => String(u).endsWith("/followup"))!;
    expect(JSON.parse(String(follow[1]!.body)).contextPayload.topic.title).toBe("Launch v2");
  });

  it("another message reviewed while a follow-up is out: the old answer stays out of the new thread", async () => {
    let answer: (r: Response) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (String(u).endsWith("/analyze")) {
        n++;
        return Promise.resolve(new Response(JSON.stringify(analysis(n === 1 ? "Could we move it?" : "Could we keep it?")), { status: 200 }));
      }
      return new Promise<Response>((r) => (answer = r));
    }));
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    rerender(<ReviewSentMessageModal sentMessage="Keep the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    await act(async () => answer(new Response(JSON.stringify({ response: { reply: "It reads as firm, not rude.", conversationStarters: [] } }), { status: 200 })));
    await settle();
    expect(screen.queryByText("It reads as firm, not rude.")).toBeNull();
  });
});
