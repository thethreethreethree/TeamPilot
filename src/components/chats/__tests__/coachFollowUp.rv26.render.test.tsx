// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

/**
 * Cross-exam round 26: mutation survivors on round 25's follow-up handling in the Coach panel and the sent-message
 * review. Each test below fails on the mutation named in its comment and passes on the current code.
 */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const analysis = (rev: string) => ({
  response: {
    classification: "needs_work",
    needsImprovement: true,
    improvement: { suggestedRevision: rev, principleCited: { name: "Ask", book: "B", sectionRef: "1" }, whyContext: "C.", whySentence: "W." },
    conversationStarters: ["Why Friday?"],
  },
});
const PH = "Ask me anything about this draft…";
const PHR = "Ask me anything about this message…";
const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };

async function panelShowing(followup: () => Promise<Response>) {
  let n = 0;
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    if (String(u).endsWith("/analyze")) {
      n++;
      return new Response(JSON.stringify(analysis(n === 1 ? "First revision." : "Second revision.")), { status: 200 });
    }
    return followup();
  }));
  const r = render(<CoachPanelV5 {...props} askCoachToken={0} />);
  r.rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
  await settle();
  await screen.findByPlaceholderText(PH);
  return r;
}

// Survivor p6 / r6: FollowUpInput's put-back `setValue((cur) => (cur.trim() ? cur : trimmed))` replaced by
// `setValue(trimmed)`. The box is disabled while a follow-up is out, but a newer analysis (Ask Coach again, or a new
// message in the review) shows a live box while the old follow-up is still out. Words typed there were overwritten by
// the old question when the old follow-up came back unanswered.
describe("round 26: an old follow-up that comes back never writes over words typed since", () => {
  it("Coach panel", async () => {
    let release: (r: Response) => void = () => {};
    const { rerender } = await panelShowing(() => new Promise<Response>((r) => { release = r; }));
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    rerender(<CoachPanelV5 {...props} askCoachToken={2} />);
    await settle();
    expect(screen.getAllByText("Second revision.").length).toBeGreaterThan(0);
    const box = screen.getByPlaceholderText(PH) as HTMLInputElement;
    expect(box.disabled).toBe(false);
    fireEvent.change(box, { target: { value: "New words for the new analysis" } });
    await act(async () => {
      release(new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("New words for the new analysis");
  });

  it("sent-message review", async () => {
    let release: (r: Response) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        n++;
        return new Response(JSON.stringify(analysis(n === 1 ? "Could we move it?" : "Could we keep it?")), { status: 200 });
      }
      return new Promise<Response>((r) => { release = r; });
    }));
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PHR), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PHR), { key: "Enter" });
    await settle();
    rerender(<ReviewSentMessageModal sentMessage="Keep the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    expect(screen.getAllByText("Could we keep it?").length).toBeGreaterThan(0);
    const box = screen.getByPlaceholderText(PHR) as HTMLInputElement;
    expect(box.disabled).toBe(false);
    fireEvent.change(box, { target: { value: "New words for the new message" } });
    await act(async () => {
      release(new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect((screen.getByPlaceholderText(PHR) as HTMLInputElement).value).toBe("New words for the new message");
  });
});

// Survivors p10 / r10 (signed-out note always "back in the box") and p12 / r12 (network-failure note always "back in
// the box"): a tapped question that got no answer while the box held the rep's own words. The box keeps those words, so
// the note must not say the question is back in it.
const SIGNED_OUT_KEPT = "Your sign-in has ended. Sign in again. Ask your question again once you have; the box keeps what you had typed.";
const NET_KEPT = /Your question did not get an answer: ask it again\. The box keeps what you had typed\./;

describe("round 26: the note under a failed tapped question, box holding the rep's own words (Coach panel)", () => {
  it("signed out", async () => {
    await panelShowing(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "My own question" } });
    fireEvent.click(screen.getByRole("button", { name: "Why Friday?" }));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("My own question");
    expect(screen.queryByText(/back in the box/)).toBeNull();
    expect(screen.getByText(SIGNED_OUT_KEPT)).toBeTruthy();
  });
  it("connection dropped", async () => {
    await panelShowing(async () => { throw new TypeError("Failed to fetch"); });
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "My own question" } });
    fireEvent.click(screen.getByRole("button", { name: "Why Friday?" }));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("My own question");
    expect(screen.queryByText(/back in the box/)).toBeNull();
    expect(screen.getByText(NET_KEPT)).toBeTruthy();
  });
});

describe("round 26: the note under a failed tapped question, box holding the rep's own words (review)", () => {
  async function reviewShowing(followup: () => Promise<Response>) {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/analyze") ? new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 }) : followup())));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await screen.findByPlaceholderText(PHR);
  }
  it("signed out", async () => {
    await reviewShowing(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    fireEvent.change(screen.getByPlaceholderText(PHR), { target: { value: "My own question" } });
    fireEvent.click(screen.getByRole("button", { name: "Why Friday?" }));
    await settle();
    expect((screen.getByPlaceholderText(PHR) as HTMLInputElement).value).toBe("My own question");
    expect(screen.queryByText(/back in the box/)).toBeNull();
    expect(screen.getByText(SIGNED_OUT_KEPT)).toBeTruthy();
  });
  it("connection dropped", async () => {
    await reviewShowing(async () => { throw new TypeError("Failed to fetch"); });
    fireEvent.change(screen.getByPlaceholderText(PHR), { target: { value: "My own question" } });
    fireEvent.click(screen.getByRole("button", { name: "Why Friday?" }));
    await settle();
    expect((screen.getByPlaceholderText(PHR) as HTMLInputElement).value).toBe("My own question");
    expect(screen.queryByText(/back in the box/)).toBeNull();
    expect(screen.getByText(NET_KEPT)).toBeTruthy();
  });
});
