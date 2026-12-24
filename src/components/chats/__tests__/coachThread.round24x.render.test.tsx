// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";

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

// Cross-exam round 24: CoachPanelV5 sendFollowUp (~line 330) returns true ("answered") whenever the answer came back,
// even when setState found the panel no longer "showing" and the answer landed nowhere. Editing the draft while a
// follow-up is out resets the panel to idle (the draft effect) WITHOUT bumping analysisGenRef, so superseded() is false:
// the answer is dropped, the box (cleared on send) is not given the question back, and the next analysis opens with an
// empty box. A failed answer in the same spot DOES put the question back (returns false), so the typed question survives
// a failure but not a success that nobody saw.
describe("round 24: a follow-up whose answer lands nowhere keeps the question", () => {
  it("draft edited while the follow-up is out: the next analysis has the question back in the box", async () => {
    let release: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      return new Promise<Response>((r) => { release = r; });
    }));
    const props = { contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} draft="Move the launch." askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} draft="Move the launch." askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    // The rep keeps writing: the panel resets to idle for the new draft.
    rerender(<CoachPanelV5 {...props} draft="Move the launch to Friday." askCoachToken={1} />);
    await settle();
    await act(async () => {
      release(new Response(JSON.stringify({ response: { reply: "Answer nobody sees.", conversationStarters: [] } }), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText("Answer nobody sees.")).toBeNull();
    rerender(<CoachPanelV5 {...props} draft="Move the launch to Friday." askCoachToken={2} />);
    await settle();
    expect((await screen.findByPlaceholderText(PH) as HTMLInputElement).value).toBe("Is this too blunt?");
  });
});

import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

// Cross-exam round 24: ReviewSentMessageModal's analyze effect depends on [sentMessage, contextPayload], and the only
// caller (src/app/dashboard/chats/[id]/page.tsx ~line 1719) passes contextPayload as an object literal built in render.
// That page re-renders every 5 seconds (the message poll at ~line 271 calls setMessages with a fresh array). Each
// re-render with the modal open aborts the analysis and starts a new billed one; when it lands, the review's follow-up
// thread is replaced with turns: [], so a question the rep asked and its answer vanish. An analysis slower than 5 s never
// finishes at all. Nothing guards a follow-up from landing on the re-run analysis either (no generation check here).
describe("round 24: the sent-message review survives the chat page re-rendering", () => {
  it("a re-render with the same payload content neither re-analyzes nor wipes the thread", async () => {
    let analyses = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        analyses++;
        return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      }
      return new Response(JSON.stringify({ response: { reply: "It read as firm, not blunt.", conversationStarters: [] } }), { status: 200 });
    }));
    const payload = () => ({ recentThread: [{ author: "Ana", body: "Move the launch.", timestamp: "" }], topic: { title: "Launch" } });
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    const PH = "Ask me anything about this message…";
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText("It read as firm, not blunt.")).toBeTruthy();
    // The chat page's 5-second poll re-renders it with a new (equal) payload object.
    rerender(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(analyses).toBe(1);
    expect(screen.getByText("It read as firm, not blunt.")).toBeTruthy();
  });
});

// Mutation survivor round 24 (k-sup-json): CoachPanelV5's second superseded() check, after `await res.json()`
// (~line 286), can be removed with the suite green. The headers can arrive before Ask is pressed again and the body
// after; without that check the old answer lands in the new analysis.
describe("round 24: a follow-up whose body arrives after a newer analysis", () => {
  it("does not land in the newer analysis", async () => {
    let releaseBody: (v: unknown) => void = () => {};
    let analyses = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        analyses++;
        return new Response(JSON.stringify(analysis(analyses === 1 ? "First revision." : "Second revision.")), { status: 200 });
      }
      return { ok: true, status: 200, json: () => new Promise((r) => { releaseBody = r; }) } as unknown as Response;
    }));
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    rerender(<CoachPanelV5 {...props} askCoachToken={2} />);
    await settle();
    expect(screen.getAllByText("Second revision.").length).toBeGreaterThan(0);
    await act(async () => {
      releaseBody({ response: { reply: "Answer about the FIRST revision.", conversationStarters: [] } });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText("Answer about the FIRST revision.")).toBeNull();
  });
});
