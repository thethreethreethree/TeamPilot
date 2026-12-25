// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { AssistantPanel } from "../AssistantPanel";

/**
 * An instruction the assistant did not answer goes back into the box (founder 2026-12-24). The box was emptied as the
 * request left; a failure then left nothing typed on screen, and a sign-in that ended took the page away with it.
 */
const PH = "Tell me what to schedule, or ask a question…";
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
window.HTMLElement.prototype.scrollIntoView = () => {};

async function sendWith(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(answer));
  render(<AssistantPanel />);
  fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Cancel the shift on 2026-08-24" } });
  fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
  const send = screen.queryByRole("button", { name: /send/i });
  if (send && (screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value) fireEvent.click(send);
  await settle();
}

describe("the schedule assistant keeps an unanswered instruction", () => {
  it("a refusal puts the instruction back and takes its bubble away", async () => {
    // The route's real answer to a signed-out request; the panel gives the shared sentence instead (supervisor round 21).
    await sendWith(async () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }));
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Cancel the shift on 2026-08-24");
    expect(screen.getByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
    expect(screen.queryByText(/Not authenticated/)).toBeNull();
    expect(screen.queryAllByText("Cancel the shift on 2026-08-24").filter((el) => el.tagName !== "TEXTAREA")).toEqual([]);
  });

  it("no answer puts it back and says so", async () => {
    await sendWith(async () => { throw new TypeError("Failed to fetch"); });
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Cancel the shift on 2026-08-24");
    expect(screen.getByText("Couldn't reach the server. Your instruction is back in the box.")).toBeTruthy();
  });

  it("something typed while it was out is not overwritten by the instruction coming back", async () => {
    let answer: (r: Response) => void = () => {};
    await sendWith(() => new Promise<Response>((r) => (answer = r)));
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Who is working this week?" } });
    await act(async () => answer(new Response(JSON.stringify({ error: "Busy" }), { status: 503 })));
    await settle();
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Who is working this week?");
  });

  it("an answer leaves the box empty and the instruction in the thread", async () => {
    await sendWith(async () => new Response(JSON.stringify({ reply: "Done thinking", proposals: [] }), { status: 200 }));
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("");
    expect(screen.getByText("Done thinking")).toBeTruthy();
  });
});

// Batch G: an answer cut off on the way back was told as "Couldn't reach the server"; applying a change whose answer
// was lost said "Couldn't apply", though the step may have been recorded.
describe("the schedule assistant says what happened when an answer is cut off or lost", () => {
  it("a reply cut off on the way back says so and puts the instruction back", async () => {
    await sendWith(async () => new Response('{"reply":"Cancel', { status: 200 }));
    expect((screen.getByPlaceholderText(PH) as HTMLTextAreaElement).value).toBe("Cancel the shift on 2026-08-24");
    expect(screen.getByText(/answer was cut off on the way back/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't reach the server/)).toBeNull();
  });

  it("a reply with no text is treated as cut off, not shown as an empty bubble", async () => {
    await sendWith(async () => new Response(JSON.stringify({ proposals: [] }), { status: 200 }));
    expect(screen.getByText(/answer was cut off on the way back/)).toBeTruthy();
  });

  const proposal = { summary: "Cancel the 24th", events: [{ kind: "shift_cancelled" }, { kind: "shift_cancelled" }], impact: [] };
  async function applyWith(eventAnswer: () => Promise<Response>) {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).endsWith("/api/schedule/assistant")) return new Response(JSON.stringify({ reply: "Here is the change.", proposals: [proposal] }), { status: 200 });
      n++;
      return n === 1 ? new Response(JSON.stringify({ ok: true }), { status: 200 }) : eventAnswer();
    }));
    render(<AssistantPanel />);
    fireEvent.change(screen.getByPlaceholderText(PH), { target: { value: "Cancel the shift on 2026-08-24" } });
    fireEvent.keyDown(screen.getByPlaceholderText(PH), { key: "Enter" });
    await settle();
    fireEvent.click(await screen.findByRole("button", { name: /^apply$/i }));
    await settle();
  }

  it("a step with no answer says the change may be partly made", async () => {
    await applyWith(async () => { throw new TypeError("Failed to fetch"); });
    expect(screen.getByText(/part of this change may have been made\. Check the schedule before applying again\. Retry/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't apply/)).toBeNull();
  });

  it("a server failure with no sentence says the same", async () => {
    await applyWith(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    expect(screen.getByText(/part of this change may have been made/)).toBeTruthy();
  });

  // The panel kept its own copy of the rule, which left out a timeout (408); it now uses the shared one.
  it("a timeout with no sentence says the change may be partly made", async () => {
    await applyWith(async () => new Response("", { status: 408 }));
    expect(screen.getByText(/part of this change may have been made/)).toBeTruthy();
    expect(screen.queryByText(/Couldn't apply/)).toBeNull();
  });

  it("a refusal says why, once, with one full stop", async () => {
    await applyWith(async () => new Response(JSON.stringify({ error: "Sam is on leave that day." }), { status: 409 }));
    expect(screen.getByText("Couldn't apply: Sam is on leave that day. Retry")).toBeTruthy();
  });
});
