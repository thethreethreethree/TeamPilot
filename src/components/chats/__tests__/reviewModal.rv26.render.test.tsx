// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

/**
 * Cross-exam round 26 on the sent-message review's new Try again (round 25). The house rule (src/lib/http/signedOut.ts,
 * supervisor rounds 6, 7 and 17; LoadFailedLine): a failure line whose read was refused for the sign-in also offers the
 * way back (Sign in, in a new tab), because Try again alone cannot work while signed out. The review's analysis error
 * says "Your sign-in has ended. Sign in again." with only Try again beside it.
 */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const payload = () => ({ recentThread: [{ author: "Sam", body: "Move the launch.", timestamp: "" }], topic: { title: "Launch" } });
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

describe("round 26: a signed-out review analysis offers the way back", () => {
  it("says the sign-in ended and offers Sign in, not only Try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(screen.getByText(/Your sign-in has ended/)).toBeTruthy();
    const link = screen.queryByRole("link", { name: /Sign in/ });
    expect(link).not.toBeNull();
  });
});

// Mutation guards on round 25's Try again and the render-time reset.
describe("round 26: the review's Try again and reset", () => {
  it("Try again runs the analysis once more and shows its answer", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n++;
      if (n === 1) return new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 });
      return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
    }));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(screen.getByText("The Coach is busy.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(n).toBe(2);
    expect(screen.queryByText("The Coach is busy.")).toBeNull();
    expect(screen.getAllByText("Could we move it?").length).toBeGreaterThan(0);
  });

  it("a new message shows loading at once, not the old analysis", async () => {
    let releaseSecond: (r: Response) => void = () => {};
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n++;
      if (n === 1) return new Response(JSON.stringify(analysis("Could we move it?")), { status: 200 });
      return new Promise<Response>((r) => { releaseSecond = r; });
    }));
    const { rerender } = render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(screen.getAllByText("Could we move it?").length).toBeGreaterThan(0);
    rerender(<ReviewSentMessageModal sentMessage="Keep the launch." contextPayload={payload()} onClose={() => {}} />);
    expect(screen.queryByText("Could we move it?")).toBeNull();
    await act(async () => {
      releaseSecond(new Response(JSON.stringify(analysis("Could we keep it?")), { status: 200 }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getAllByText("Could we keep it?").length).toBeGreaterThan(0);
  });
});

// Survivor r22: the analysis error's body went through namingSignedOut; without it a signed-out review said the route's
// "Not authenticated." instead of the one signed-out sentence. Survivor r19: Try again without the loading step left the
// old failure on screen while the analysis ran again, so the press looked like it did nothing.
describe("round 26: the review analysis error's words and Try again's loading step", () => {
  it("a signed-out analysis says the sign-in ended, not the route's words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    expect(screen.getByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
    expect(screen.queryByText("Not authenticated.")).toBeNull();
  });

  it("pressing Try again takes the old failure off at once", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n++;
      if (n === 1) return new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 });
      return new Promise<Response>(() => {});
    }));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={payload()} onClose={() => {}} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(n).toBe(2);
    expect(screen.queryByText("The Coach is busy.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
