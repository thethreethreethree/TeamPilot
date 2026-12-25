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
const replies = () => screen.getAllByRole("button", { name: /^Reply$/ }) as HTMLButtonElement[];

describe("DisputeQueue (round 36)", () => {
  it("a reply with no answer holds Reply until the note changes", async () => {
    const seen = serve();
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "Listened back" } });
    fireEvent.click(replies()[0]!);
    expect(await screen.findByText(/then change the reply to send it again\./)).toBeTruthy();
    expect(replies()[0]!.disabled).toBe(true);
    fireEvent.click(replies()[0]!);
    expect(seen.posts.length).toBe(1);
    fireEvent.change(notes()[0]!, { target: { value: "Listened back again" } });
    expect(replies()[0]!.disabled).toBe(false);
  });

  it("a correction with no answer holds Correct and reply until the note or the grade changes", async () => {
    const seen = serve();
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "You were right" } });
    fireEvent.change(screen.getAllByLabelText(/correct it/i)[0]!, { target: { value: "hit" } });
    const correct = () => screen.getAllByRole("button", { name: /Correct and reply/i })[0] as HTMLButtonElement;
    fireEvent.click(correct());
    expect(await screen.findByText(/then change the note or the grade to correct it again\./)).toBeTruthy();
    expect(correct().disabled).toBe(true);
    fireEvent.click(correct());
    expect(seen.posts.length).toBe(1);
    fireEvent.change(notes()[0]!, { target: { value: "You were right, fixed" } });
    expect(correct().disabled).toBe(false);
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
    expect(await screen.findByText("The server did not answer, so the reply may have been saved. Check the queue, then change the reply to send it again.")).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
