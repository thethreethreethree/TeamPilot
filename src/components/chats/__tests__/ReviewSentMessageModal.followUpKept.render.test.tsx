// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ReviewSentMessageModal } from "../ReviewSentMessageModal";

/**
 * A follow-up question about a sent message that the Coach did not answer comes back into the box (founder
 * 2026-12-24). The box was emptied as the question left.
 */
const PH = "Ask me anything about this message…";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const analysis = {
  response: {
    classification: "needs_work",
    needsImprovement: true,
    improvement: {
      suggestedRevision: "Could we move the launch to Friday?",
      principleCited: { name: "Ask, don't tell", book: "A book", sectionRef: "1" },
      whyContext: "Context.",
      whySentence: "Why.",
    },
    conversationStarters: ["Why Friday?"],
  },
};

async function openReview(followup: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/analyze") ? new Response(JSON.stringify(analysis), { status: 200 }) : followup())));
  render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
  await settle();
  fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "Was this too blunt?" } });
  fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
  await settle();
}

describe("the sent-message review box keeps an unanswered question", () => {
  it("an ended sign-in puts the question back and says to sign in, not the route's words", async () => {
    // The route's real answer (followup/route.ts): supervisor round 21 found the test faked a friendlier one.
    await openReview(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Was this too blunt?");
    expect(screen.getByText(/Your sign-in has ended\. Sign in again\. Your question is back in the box to ask once you have\./)).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
  });

  it("any other refusal keeps the route's words and the question", async () => {
    await openReview(async () => new Response(JSON.stringify({ error: "Too many questions. Try again in a minute." }), { status: 429 }));
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Was this too blunt?");
    expect(screen.getByText(/Too many questions\. Try again in a minute\. Your question is back in the box to ask again\./)).toBeTruthy();
  });

  it("no answer puts it back", async () => {
    await openReview(async () => { throw new TypeError("Failed to fetch"); });
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Was this too blunt?");
  });

  it("an answer leaves the box empty", async () => {
    await openReview(async () => new Response(JSON.stringify({ response: { reply: "A little.", conversationStarters: [] } }), { status: 200 }));
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("");
    expect(screen.getByText("A little.")).toBeTruthy();
  });

  it("asking again after a refusal shows the question once, and the failed exchange is not sent as conversation (cross-exam round 18)", async () => {
    const bodies: Array<{ priorTurns: Array<{ role: string; content: string }> }> = [];
    let n = 0;
    await openReview(async () => {
      n++;
      return n === 1
        ? new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 })
        : new Response(JSON.stringify({ response: { reply: "A little.", conversationStarters: [] } }), { status: 200 });
    });
    expect(screen.getByText("The Coach is busy. Your question is back in the box to ask again.")).toBeTruthy();
    expect(screen.queryAllByText("Was this too blunt?")).toHaveLength(0);
    const fetchMock = globalThis.fetch as unknown as { mock: { calls: Array<[string, RequestInit?]> } };
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    for (const [u, init] of fetchMock.mock.calls) if (String(u).endsWith("/followup")) bodies.push(JSON.parse(String(init?.body)));
    expect(screen.getAllByText("Was this too blunt?")).toHaveLength(1);
    expect(screen.getByText("A little.")).toBeTruthy();
    expect(bodies[1]!.priorTurns.map((t) => t.content)).toEqual(["Was this too blunt?"]);
  });

  // Supervisor round 20: a tapped suggested question that got no answer goes into the box, as the thread says it does.
  it("a suggested question the Coach could not answer goes into the box", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/analyze") ? new Response(JSON.stringify(analysis), { status: 200 }) : new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }))));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    await settle();
    fireEvent.click(await screen.findByRole("button", { name: "Why Friday?" }));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLInputElement).value).toBe("Why Friday?");
  });
});

describe("round 22: the review box", () => {
  it("an earlier signed-out note leaves the thread once a later question is answered (supervisor round 22)", async () => {
    let n = 0;
    await openReview(async () => {
      n++;
      return n === 1
        ? new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 })
        : new Response(JSON.stringify({ response: { reply: "A little.", conversationStarters: [] } }), { status: 200 });
    });
    expect(screen.getByText(/Your sign-in has ended/)).toBeTruthy();
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    expect(screen.getByText("A little.")).toBeTruthy();
    expect(screen.queryByText(/Your sign-in has ended/)).toBeNull();
  });

  it("the box is marked as kept text, so a question put back with no keystroke still counts as unsent (mutation survivor M15)", async () => {
    await openReview(async () => { throw new TypeError("Failed to fetch"); });
    expect(screen.getByPlaceholderText(PH).getAttribute("data-unsent")).toBe("kept");
  });
});
