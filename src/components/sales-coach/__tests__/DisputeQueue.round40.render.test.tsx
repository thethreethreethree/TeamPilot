// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { DisputeQueue } from "../DisputeQueue";

/**
 * Sweep 2026-12-25 (cross-exam round 40): Try again on a lost correction whose queue read failed says what a read that
 * works found in the correction's own words (not the reply's); a Try again that a newer read replaced says to check,
 * never that the queue was read.
 */
const base = { sessionId: "s1", repId: "rep1", actorId: "rep1", timestampS: 200, note: "I was confident.", filedAt: "2026-09-20T10:00:00.000Z", open: true, answer: null };
const A = { ...base, id: "d1", pitchId: "11111111-1111-4111-8111-111111111111", itemId: "deliv.tone", itemLabel: "Tone and certainty" };
const B = { ...base, id: "d2", pitchId: "22222222-2222-4222-8222-222222222222", itemId: "deliv.pace", itemLabel: "Pace and pausing" };
const QUEUE = "/api/coach/sales-session/pitch-score/disputes";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const ok = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
function serve(read: (n: number) => Promise<Response>) {
  const seen = { reads: 0, posts: [] as string[] };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") { seen.posts.push(url); return lost(); }
    if (url.startsWith(QUEUE)) { seen.reads += 1; return read(seen.reads); }
    return ok({}, 404);
  }));
  return seen;
}
const notes = () => screen.getAllByLabelText(/Reply to this dispute/i) as HTMLTextAreaElement[];
const replies = () => screen.getAllByRole("button", { name: /^Reply( again anyway)?$/ }) as HTMLButtonElement[];
const corrects = () => screen.getAllByRole("button", { name: /Correct and reply/i }) as HTMLButtonElement[];
const CORRECT_UNREAD = /the score may have been corrected, and the queue could not be read again\. Try again to read it/;
const REPLY_UNREAD = /the reply may have been saved, and the queue could not be read again\. Try again to read it before replying again\./;

describe("DisputeQueue: Try again on a held line (round 40)", () => {
  it("a lost correction whose read failed: a Try again that works says the score may have been corrected, in the correction's words", async () => {
    serve((n) => (n === 2 ? ok({ error: "x" }, 500) : ok({ disputes: [A, B] })));
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "You were right" } });
    fireEvent.change(screen.getAllByLabelText(/correct it/i)[0]!, { target: { value: "hit" } });
    fireEvent.click(corrects()[0]!);
    const said = await screen.findByText(CORRECT_UNREAD);
    const line = said.closest("[role=alert]") as HTMLElement;
    await act(async () => { fireEvent.click(line.querySelector("button") as HTMLButtonElement); });
    expect(await screen.findByText("The server did not answer, so the score may have been corrected. The queue was read again, but it does not show scores: check the call's score, and press Correct and reply again anyway only if it was not corrected, since each correction is logged.")).toBeTruthy();
    expect(screen.queryByText(/the reply may have been saved/)).toBeNull();
    expect(notes()[0]!.value).toBe("You were right");
    expect(corrects()[0]!.textContent).toBe("Correct and reply again anyway");
    expect(corrects()[0]!.disabled).toBe(false);
  });

  it("a Try again that a newer read replaced says to check the queue, not that it was read", async () => {
    let releaseA: () => void = () => {};
    const seen = serve(async (n) => {
      if (n === 2 || n === 3) return ok({ error: "x" }, 500);
      if (n === 4) await new Promise<void>((r) => { releaseA = r; });
      return ok({ disputes: [A, B] });
    });
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    // Both cards lose a reply, and both reads fail.
    fireEvent.change(notes()[0]!, { target: { value: "Listened back" } });
    fireEvent.click(replies()[0]!);
    await screen.findByText(REPLY_UNREAD);
    fireEvent.change(notes()[1]!, { target: { value: "Also listened" } });
    fireEvent.click(replies()[1]!);
    await waitFor(() => expect(screen.getAllByText(REPLY_UNREAD)).toHaveLength(2));
    // The first card's Try again is out (read 4) when the second card's Try again starts a newer read (read 5).
    const lines = screen.getAllByText(REPLY_UNREAD).map((s) => s.closest("[role=alert]") as HTMLElement);
    fireEvent.click(lines[0]!.querySelector("button") as HTMLButtonElement);
    await waitFor(() => expect(seen.reads).toBe(4));
    await act(async () => { fireEvent.click(lines[1]!.querySelector("button") as HTMLButtonElement); });
    await waitFor(() => expect(seen.reads).toBe(5));
    await act(async () => { releaseA(); });
    expect(await screen.findByText("The server did not answer, so the reply may have been saved. Another read of the queue replaced the one for this reply: Try again reads it before replying again.")).toBeTruthy();
    expect(screen.getByText("The server did not answer, and the queue read just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway sends it once more.")).toBeTruthy();
    expect(seen.posts).toHaveLength(2);
  });
});
