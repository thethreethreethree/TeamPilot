// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

/**
 * Cross-exam round 25: mutation survivors on the round-23/24 follow-up lines. Each test passes on the current code and
 * fails on the named mutation.
 *  k-gen-dismiss     CoachPanelV5 dismiss() without its generation bump
 *  k-gen-accept      CoachPanelV5 acceptRevision() without its generation bump (six callers pass no onAcceptRevision,
 *                    so "Use this revision" does not change the draft and the draft effect never runs)
 *  k-true-suppressed sendFollowUp returning false on the control-window answer
 *  r-sup-fetch       ReviewSentMessageModal: the check after fetch (a failure answering after the new analysis)
 *  r-sup-catch       ReviewSentMessageModal: the check in catch (a dropped connection after the new analysis)
 *  r-sup-json        ReviewSentMessageModal: the check after reading the answer body. The round-24 record calls it
 *                    equivalent ("the generation check after fetch covers the same case"); it is not: the headers can
 *                    arrive before the new message's analysis lands and the body after it.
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
const PH = "Ask me anything about this draft…";

async function panelWithFollowUpOut() {
  let release: (r: Response) => void = () => {};
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
    return new Promise<Response>((r) => { release = r; });
  }));
  const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
  const view = render(<CoachPanelV5 {...props} askCoachToken={0} />);
  view.rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
  await settle();
  fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
  fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
  await settle();
  return { ...view, props, release: (r: Response) => release(r) };
}

describe("Coach panel: a reset while a follow-up is out gives the question back", () => {
  it("dismissed: the answer lands nowhere and the next analysis has the question in the box", async () => {
    const { rerender, props, release } = await panelWithFollowUpOut();
    fireEvent.click(screen.getAllByText("Send as written")[0] ?? screen.getByLabelText("Dismiss coach"));
    await settle();
    await act(async () => {
      release(new Response(JSON.stringify({ response: { reply: "Answer nobody sees.", conversationStarters: [] } }), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    rerender(<CoachPanelV5 {...props} askCoachToken={2} />);
    await settle();
    expect((await screen.findByPlaceholderText(PH) as HTMLInputElement).value).toBe("Is this too blunt?");
  });

  it("revision used on a surface with no onAcceptRevision: the question comes back", async () => {
    const { rerender, props, release } = await panelWithFollowUpOut();
    fireEvent.click(screen.getByText("Use this revision"));
    await settle();
    await act(async () => {
      release(new Response(JSON.stringify({ response: { reply: "Answer nobody sees.", conversationStarters: [] } }), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    rerender(<CoachPanelV5 {...props} askCoachToken={2} />);
    await settle();
    expect((await screen.findByPlaceholderText(PH) as HTMLInputElement).value).toBe("Is this too blunt?");
  });

  it("a control-window answer counts as answered: the box stays empty", async () => {
    const { release } = await panelWithFollowUpOut();
    await act(async () => {
      release(new Response(JSON.stringify({ suppressed: true }), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("");
  });
});

const PHR = "Ask me anything about this message…";
const payload = () => ({ recentThread: [{ author: "Sam", body: "Move the launch.", timestamp: "" }], topic: { title: "Launch" } });

async function reviewWithFollowUpOut() {
  let answer: (r: Response) => void = () => {};
  let fail: (e: Error) => void = () => {};
  let n = 0;
  vi.stubGlobal("fetch", vi.fn((u: string) => {
    if (String(u).endsWith("/analyze")) {
      n++;
      return Promise.resolve(new Response(JSON.stringify(analysis(n === 1 ? "Could we move it?" : "Could we keep it?")), { status: 200 }));
    }
    return new Promise<Response>((r, j) => { answer = r; fail = j; });
  }));
  const view = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
  await settle();
  fireEvent.change(await screen.findByPlaceholderText(PHR), { target: { value: "Was this too blunt?" } });
  fireEvent.keyDown(screen.getByPlaceholderText(PHR), { key: "Enter" });
  await settle();
  view.rerender(<ReviewSentMessageModal sentMessage="Keep the launch." contextPayload={payload()} onClose={() => {}} />);
  await settle();
  expect(screen.getAllByText("Could we keep it?").length).toBeGreaterThan(0);
  return { answer: (r: Response) => answer(r), fail: (e: Error) => fail(e) };
}

describe("Review modal: a failure from the earlier message stays out of the new thread", () => {
  it("a refused follow-up (whole answer at once)", async () => {
    const { answer } = await reviewWithFollowUpOut();
    await act(async () => {
      answer(new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText(/The Coach is busy/)).toBeNull();
    expect((screen.getByPlaceholderText(PHR) as HTMLInputElement).value).toBe("Was this too blunt?");
  });

  it("a dropped connection", async () => {
    const { fail } = await reviewWithFollowUpOut();
    await act(async () => {
      fail(new TypeError("Failed to fetch"));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText(/back in the box/)).toBeNull();
    expect((screen.getByPlaceholderText(PHR) as HTMLInputElement).value).toBe("Was this too blunt?");
  });
});

describe("Review modal: an answer whose body arrives after the new message's analysis landed", () => {
  it("an answer whose body arrives after the new message's analysis landed stays out of the new thread", async () => {
    let releaseBody: (v: unknown) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        n++;
        return new Response(JSON.stringify(analysis(n === 1 ? "Could we move it?" : "Could we keep it?")), { status: 200 });
      }
      return { ok: true, status: 200, json: () => new Promise((r) => { releaseBody = r; }) } as unknown as Response;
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
      releaseBody({ response: { reply: "About the OLD message.", conversationStarters: [] } });
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.queryByText("About the OLD message.")).toBeNull();
  });
});
