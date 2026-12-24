// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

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

// Cross-exam round 23: ReviewSentMessageModal.tsx ~line 178 (the suppressed answer) builds the thread from
// `...turnsWithUser`, not withoutFailed(turnsWithUser) as the answered path (~line 200) and CoachPanelV5 (~line 308)
// now do. A suppressed answer counts as answered (returns true), so the earlier "Your sign-in has ended…" note stays
// above it and reads like a current notice: the exact state supervisor round 22 removed everywhere else.
describe("round 23: the review modal drops earlier failed notes on every answered path", () => {
  it("a later question answered with the control-window line clears the earlier signed-out note", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      n++;
      return n === 1
        ? new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })
        : new Response(JSON.stringify({ suppressed: true }), { status: 200 });
    }));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    const PH = "Ask me anything about this message…";
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText(/Your sign-in has ended/)).toBeTruthy();
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText(/control window/)).toBeTruthy();
    expect(screen.queryByText(/Your sign-in has ended/)).toBeNull();
  });
});

// Cross-exam round 23: CoachPanelV5 sendFollowUp lands with `curr.kind === "showing" ? { ...curr, turns:
// [...withoutFailed(turnsWithUser), coachTurn] }`. If Ask is pressed again while a follow-up is out, the new analysis is
// "showing" by the time the old answer lands, and the OLD question and answer are grafted onto the NEW analysis (whose
// own thread is replaced), with the old answer's starters. The follow-up has no abort and no check that it belongs to
// the analysis on screen.
describe("round 23: a follow-up from an earlier analysis does not land in a newer one", () => {
  it("Ask again mid-follow-up: the new analysis's thread holds nothing from the old one", async () => {
    let release: (r: Response) => void = () => {};
    let analyses = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        analyses++;
        return new Response(JSON.stringify(analysis(analyses === 1 ? "First revision." : "Second revision.")), { status: 200 });
      }
      return new Promise<Response>((r) => { release = r; });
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
      release(new Response(JSON.stringify({ response: { reply: "Answer about the FIRST revision.", conversationStarters: ["Old starter?"] } }), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getAllByText("Second revision.").length).toBeGreaterThan(0);
    expect(screen.queryByText("Answer about the FIRST revision.")).toBeNull();
  });
});

// Mutation survivors K4/M2 (round 23): withoutFailed() changed to drop EVERY coach turn still passes the whole suite, so
// nothing guards that an answered turn stays in the thread when a later question is answered.
describe("round 23: answered turns stay when a later question is answered", () => {
  it("Coach panel: the first answer is still there after the second", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      n++;
      return new Response(JSON.stringify({ response: { reply: n === 1 ? "First answer." : "Second answer.", conversationStarters: [] } }), { status: 200 });
    }));
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    for (const q of ["Is this too blunt?", "What about Friday?"]) {
      fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: q } });
      fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
      await settle();
    }
    expect(screen.getByText("First answer.")).toBeTruthy();
    expect(screen.getByText("Second answer.")).toBeTruthy();
  });
  it("review modal: the first answer is still there after the second", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      n++;
      return new Response(JSON.stringify({ response: { reply: n === 1 ? "First answer." : "Second answer.", conversationStarters: [] } }), { status: 200 });
    }));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    const PH = "Ask me anything about this message…";
    for (const q of ["Was this too blunt?", "What about Friday?"]) {
      fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: q } });
      fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
      await settle();
    }
    expect(screen.getByText("First answer.")).toBeTruthy();
    expect(screen.getByText("Second answer.")).toBeTruthy();
  });
});

// Mutation survivor K2 (round 23): CoachPanelV5's suppressed path (~line 308) has no test that it drops failed notes.
describe("round 23: Coach panel, a control-window answer clears the earlier signed-out note", () => {
  it("the signed-out note leaves once the next question is answered with the control-window line", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      n++;
      return n === 1
        ? new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })
        : new Response(JSON.stringify({ suppressed: true }), { status: 200 });
    }));
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText(/Your sign-in has ended/)).toBeTruthy();
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText(/control window/)).toBeTruthy();
    expect(screen.queryByText(/Your sign-in has ended/)).toBeNull();
  });
});

// Supervisor round 23: after a sign-in note and then a timeout, only the timeout is still true.
describe("round 23 fix: a later failure replaces the earlier failure note", () => {
  const twoFailures = () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      n++;
      return n === 1
        ? new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })
        : new Response(JSON.stringify({ error: "Coach model timed out" }), { status: 500 });
    }));
  };
  it("Coach panel", async () => {
    twoFailures();
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    for (let i = 0; i < 2; i++) {
      fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
      fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
      await settle();
    }
    expect(screen.queryByText(/sign-in has ended/i)).toBeNull();
    expect(screen.getByText(/Coach model timed out/)).toBeTruthy();
  });
  it("review modal", async () => {
    twoFailures();
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    const PH = "Ask me anything about this message…";
    for (let i = 0; i < 2; i++) {
      fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
      fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
      await settle();
    }
    expect(screen.queryByText(/sign-in has ended/i)).toBeNull();
    expect(screen.getByText(/Coach model timed out/)).toBeTruthy();
  });
});

// Round 23 fix: a follow-up that FAILS after a newer analysis leaves no note in the new thread either.
describe("round 23 fix: a failed follow-up from an earlier analysis stays out of the newer one", () => {
  it.each([
    ["a refusal", (r: (x: Response) => void, _j: (e: Error) => void) => r(new Response(JSON.stringify({ error: "Coach model timed out" }), { status: 500 }))],
    ["a dropped connection", (_r: (x: Response) => void, j: (e: Error) => void) => j(new TypeError("Failed to fetch"))],
  ] as const)("%s", async (_name, finish) => {
    let resolve: (r: Response) => void = () => {};
    let reject: (e: Error) => void = () => {};
    let analyses = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) {
        analyses++;
        return new Response(JSON.stringify(analysis(analyses === 1 ? "First revision." : "Second revision.")), { status: 200 });
      }
      return new Promise<Response>((r, j) => { resolve = r; reject = j; });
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
    await act(async () => {
      finish(resolve, reject);
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getAllByText("Second revision.").length).toBeGreaterThan(0);
    expect(screen.queryByText(/timed out|Couldn.t reach|Follow-up call failed|not answered/i)).toBeNull();
  });
});

// Mutation survivors k-fail2 / m-fail2 (round 23): the dropped-connection path (the catch) replaces an earlier failure
// note too, not only the refused-answer path.
describe("round 23 fix: a dropped connection replaces the earlier failure note", () => {
  const refusedThenDropped = () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/analyze")) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      n++;
      if (n === 1) return new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
      throw new TypeError("Failed to fetch");
    }));
  };
  it("Coach panel", async () => {
    refusedThenDropped();
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    const PH = "Ask me anything about this draft…";
    for (let i = 0; i < 2; i++) {
      fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Is this too blunt?" } });
      fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
      await settle();
    }
    expect(screen.queryByText(/sign-in has ended/i)).toBeNull();
    expect(screen.getByText(/Couldn't reach the server/)).toBeTruthy();
  });
  it("review modal", async () => {
    refusedThenDropped();
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    const PH = "Ask me anything about this message…";
    for (let i = 0; i < 2; i++) {
      fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
      fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
      await settle();
    }
    expect(screen.queryByText(/sign-in has ended/i)).toBeNull();
    expect(screen.getByText(/Couldn't reach the server/)).toBeTruthy();
  });
});
