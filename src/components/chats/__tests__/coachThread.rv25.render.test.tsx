// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

/**
 * Cross-exam round 25. A follow-up's answer is checked against the analysis it was asked under after the headers arrive
 * and, on success, again after the body is read. On FAILURE the body is read (namingSignedOut(res.status, await
 * res.json())) with no check after it, so a failure whose body arrives after a newer analysis lands its note ("… Your
 * question is back in the box to ask again.") in the newer thread, and strips that thread's own failure notes.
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

describe("round 25: a failed follow-up whose body arrives after a newer analysis (Coach panel)", () => {
  it("does not put its failure note in the newer analysis", async () => {
    let releaseBody: (v: unknown) => void = () => {};
    let analyses = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        analyses++;
        return new Response(JSON.stringify(analysis(analyses === 1 ? "First revision." : "Second revision.")), { status: 200 });
      }
      return { ok: false, status: 503, json: () => new Promise((r) => { releaseBody = r; }) } as unknown as Response;
    }));
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    // Ask Coach again: a newer analysis replaces the one the follow-up was asked under.
    rerender(<CoachPanelV5 {...props} askCoachToken={2} />);
    await settle();
    expect(screen.getAllByText("Second revision.").length).toBeGreaterThan(0);
    await act(async () => {
      releaseBody({ error: "The Coach is busy." });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText(/The Coach is busy/)).toBeNull();
    // Not answered: the question is back in the box of the analysis now on screen.
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Is this too blunt?");
  });
});

const PHR = "Ask me anything about this message…";
const payload = () => ({ recentThread: [{ author: "Sam", body: "Move the launch.", timestamp: "" }], topic: { title: "Launch" } });

describe("round 25: the review modal, a follow-up whose body arrives after the reviewed message changed", () => {
  it("a failure note does not land in the new message's thread", async () => {
    let releaseBody: (v: unknown) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        n++;
        return new Response(JSON.stringify(analysis(n === 1 ? "Could we move it?" : "Could we keep it?")), { status: 200 });
      }
      return { ok: false, status: 503, json: () => new Promise((r) => { releaseBody = r; }) } as unknown as Response;
    }));
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PHR), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PHR), { key: "Enter" });
    await settle();
    rerender(<ReviewSentMessageModal sentMessage="Keep the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(screen.getAllByText("Could we keep it?").length).toBeGreaterThan(0);
    await act(async () => {
      releaseBody({ error: "The Coach is busy." });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText(/The Coach is busy/)).toBeNull();
  });

});

// Cross-exam round 25: the review's analysis effect re-runs when sentMessage changes (an edit of the message from another
// device reaches the open modal through the chat page's poll), but it never resets the state to loading. The OLD
// analysis and thread stay on screen and stay askable while the new analysis runs. A follow-up asked in that window
// captures the NEW generation (the bump already happened), so superseded() never fires, and its answer is written as
// [...turnsWithUser, answer] over the new analysis: the old thread and the question about the old text land in the new
// message's review.
describe("round 25: the review modal while the analysis of an edited message is still running", () => {
  it("a follow-up asked on the old analysis does not carry the old thread into the new one", async () => {
    let releaseAnalysis: (r: Response) => void = () => {};
    let releaseAnswer: (r: Response) => void = () => {};
    let n = 0;
    let followUps = 0;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (String(u).endsWith("/analyze")) {
        n++;
        if (n === 1) return Promise.resolve(new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 }));
        return new Promise<Response>((r) => (releaseAnalysis = r));
      }
      followUps++;
      if (followUps === 1) return Promise.resolve(new Response(JSON.stringify({ response: { reply: "Old answer one.", conversationStarters: [] } }), { status: 200 }));
      return new Promise<Response>((r) => (releaseAnswer = r));
    }));
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PHR), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PHR), { key: "Enter" });
    await settle();
    expect(screen.getByText("Old answer one.")).toBeTruthy();
    // The message was edited elsewhere: the modal re-analyzes, the new analysis is still out.
    rerender(<ReviewSentMessageModal sentMessage="Keep the launch, add a beta." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    const box = screen.queryByPlaceholderText(PHR);
    if (box) {
      fireEvent.change(box, { target: { value: "And the tone?" } });
      fireEvent.keyDown(box, { key: "Enter" });
      await settle();
    }
    await act(async () => {
      releaseAnalysis(new Response(JSON.stringify(analysis("Could we keep it and add a beta?")), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    await act(async () => {
      releaseAnswer(new Response(JSON.stringify({ response: { reply: "Old answer two.", conversationStarters: [] } }), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getAllByText("Could we keep it and add a beta?").length).toBeGreaterThan(0);
    expect(screen.queryByText("Old answer one.")).toBeNull();
    expect(screen.queryByText("Was this too blunt?")).toBeNull();
  });
});
