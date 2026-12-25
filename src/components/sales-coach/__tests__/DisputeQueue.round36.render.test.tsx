// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { DisputeQueue } from "../DisputeQueue";

/**
 * Supervisor round 36: after a lost answer, Reply and Correct and reply stayed live with the same note, so one more press
 * put a second reply on record or a second logged override. Cross-exam round 36, D6: a read of the queue that a newer
 * read overtook was said as "could not be read again".
 */
const base = { sessionId: "s1", repId: "rep1", actorId: "rep1", timestampS: 200, note: "I was confident.", filedAt: "2026-09-20T10:00:00.000Z", open: true, answer: null };
const A = { ...base, id: "d1", pitchId: "11111111-1111-4111-8111-111111111111", itemId: "deliv.tone", itemLabel: "Tone and certainty" };
const B = { ...base, id: "d2", pitchId: "22222222-2222-4222-8222-222222222222", itemId: "deliv.pace", itemLabel: "Pace and pausing" };
const QUEUE = "/api/coach/sales-session/pitch-score/disputes";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function serve(opts: { held?: (n: number) => Promise<void> } = {}) {
  const seen = { posts: [] as string[], reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") { seen.posts.push(url); throw new TypeError("Failed to fetch"); }
    if (url.startsWith(QUEUE)) {
      seen.reads += 1;
      const n = seen.reads;
      if (opts.held) await opts.held(n);
      return new Response(JSON.stringify({ disputes: [A, B] }));
    }
    return new Response("{}", { status: 404 });
  }));
  return seen;
}
const notes = () => screen.getAllByLabelText(/Reply to this dispute/i) as HTMLTextAreaElement[];
const replies = () => screen.getAllByRole("button", { name: /^Reply( again anyway)?$/ }) as HTMLButtonElement[];

describe("DisputeQueue (round 36)", () => {
  // Sweep 2026-12-25: a dispute the queue read again still shows open was not answered, so Reply again anyway sends it.
  it("a reply with no answer, the dispute still open in the read: Reply again anyway sends the same reply", async () => {
    const seen = serve();
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "Listened back" } });
    fireEvent.click(replies()[0]!);
    expect(await screen.findByText("The server did not answer, and the queue read just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway sends it once more.")).toBeTruthy();
    expect(replies()[0]!.textContent).toBe("Reply again anyway");
    expect(replies()[0]!.disabled).toBe(false);
    fireEvent.click(replies()[0]!);
    await waitFor(() => expect(seen.posts.length).toBe(2));
    fireEvent.change(notes()[0]!, { target: { value: "Listened back again" } });
    expect(replies()[0]!.textContent).toBe("Reply");
  });

  // Sweep 2026-12-25: the queue cannot show a score, so the line says to check it, and the deliberate press is offered.
  it("a correction with no answer: says to check the call's score, and offers Correct and reply again anyway", async () => {
    const seen = serve();
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "You were right" } });
    fireEvent.change(screen.getAllByLabelText(/correct it/i)[0]!, { target: { value: "hit" } });
    const correct = () => screen.getAllByRole("button", { name: /Correct and reply/i })[0] as HTMLButtonElement;
    fireEvent.click(correct());
    expect(await screen.findByText("The server did not answer, so the score may have been corrected. The queue was read again, but it does not show scores: check the call's score, and press Correct and reply again anyway only if it was not corrected, since each correction is logged.")).toBeTruthy();
    expect(correct().textContent).toBe("Correct and reply again anyway");
    expect(correct().disabled).toBe(false);
    fireEvent.click(correct());
    await waitFor(() => expect(seen.posts.length).toBe(2));
    fireEvent.change(notes()[0]!, { target: { value: "You were right, fixed" } });
    expect(correct().textContent).toBe("Correct and reply");
  });

  it("a read after a lost reply that a newer read overtook is not said as failed", async () => {
    let releaseFirst: () => void = () => {};
    const seen = serve({ held: (n) => (n === 2 ? new Promise<void>((r) => { releaseFirst = r; }) : Promise.resolve()) });
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "Listened back" } });
    fireEvent.click(replies()[0]!);
    // The second card's lost reply starts a newer read while the first card's read is out.
    await waitFor(() => expect(seen.reads).toBe(2));
    fireEvent.change(notes()[1]!, { target: { value: "Also listened" } });
    fireEvent.click(replies()[1]!);
    await act(async () => { releaseFirst(); });
    expect(await screen.findByText("The server did not answer, so the reply may have been saved. Another read of the queue replaced the one for this reply: Try again reads it before replying again.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
