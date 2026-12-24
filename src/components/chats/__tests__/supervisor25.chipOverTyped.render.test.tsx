// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { CoachPanelV5 } from "../CoachPanelV5";

// Supervisor round 25: a tapped suggested question the Coach could not answer, while the rep already had their own
// words in the box. The box keeps the rep's words (right), but the thread then says the tapped question "is back in
// the box", which is not true.
const PH = "Ask me anything about this draft…";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const analysis = {
  response: {
    classification: "needs_work",
    needsImprovement: true,
    improvement: { suggestedRevision: "Could we move the launch to Friday?", principleCited: { name: "Ask", book: "B", sectionRef: "1" }, whyContext: "C.", whySentence: "W." },
    conversationStarters: ["Why Friday?"],
  },
};

describe("supervisor 25: the words under a failed tapped question", () => {
  it("does not say the tapped question is back in the box when the box holds the rep's own words", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/analyze") ? new Response(JSON.stringify(analysis), { status: 200 }) : new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }))));
    const props = { draft: "Move the launch.", contextType: "chat_message" as const, contextPayload: {} };
    const { rerender } = render(<CoachPanelV5 {...props} askCoachToken={0} />);
    rerender(<CoachPanelV5 {...props} askCoachToken={1} />);
    await settle();
    fireEvent.change(await screen.findByPlaceholderText(PH), { target: { value: "My own question" } });
    fireEvent.click(screen.getByRole("button", { name: "Why Friday?" }));
    await settle();
    const box = screen.getByPlaceholderText(PH) as HTMLInputElement;
    expect(box.value).toBe("My own question");
    // What the thread tells the rep:
    const said = screen.queryByText(/Your question is back in the box/);
    expect(said, `thread says: ${said?.textContent}; box holds: ${box.value}`).toBeNull();
    expect(screen.getByText(/The Coach is busy\. Your question did not get an answer: ask it again\. The box keeps what you had typed\./)).toBeTruthy();
  });
});

import { ReviewSentMessageModal } from "../ReviewSentMessageModal";
describe("supervisor 25: the same words in the sent-message review", () => {
  it("does not say the tapped question is back in the box when the box holds the rep's own words", async () => {
    const PH2 = "Ask me anything about this message…";
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith("/analyze") ? new Response(JSON.stringify(analysis), { status: 200 }) : new Response(JSON.stringify({ error: "The Coach is busy." }), { status: 503 }))));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    fireEvent.change(await screen.findByPlaceholderText(PH2), { target: { value: "My own question" } });
    fireEvent.click(screen.getByRole("button", { name: "Why Friday?" }));
    await settle();
    const box = screen.getByPlaceholderText(PH2) as HTMLInputElement;
    expect(box.value).toBe("My own question");
    const said = screen.queryByText(/Your question is back in the box/);
    expect(said, `thread says: ${said?.textContent}; box holds: ${box.value}`).toBeNull();
    expect(screen.getByText(/The Coach is busy\. Your question did not get an answer: ask it again\. The box keeps what you had typed\./)).toBeTruthy();
  });
});

// Supervisor round 25: the review analyzes once per sent message, so a failed analysis stayed failed until the review was
// closed and opened again. It offers Try again, which runs the analysis once more.
describe("supervisor 25: a failed review analysis can run again", () => {
  it("shows Try again, and pressing it analyzes once more and shows the result", async () => {
    let analyses = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      analyses++;
      return analyses === 1
        ? new Response(JSON.stringify({ error: "Coach unavailable" }), { status: 503 })
        : new Response(JSON.stringify(analysis), { status: 200 });
    }));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Why Friday?" })).toBeTruthy();
    expect(analyses).toBe(2);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("supervisor 26: the review's retry line offers the way back, and a pause offers no retry", () => {
  it("a signed-out analysis offers Sign in beside Try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 401 })));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    const link = await screen.findByRole("link", { name: "Sign in" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
  it("the baseline pause says so with no Try again, since retrying cannot help", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ suppressed: true }), { status: 200 })));
    render(<ReviewSentMessageModal sentMessage="Move the launch." contextPayload={{}} onClose={() => {}} />);
    expect(await screen.findByText(/paused while the System learns your team.s baseline/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
