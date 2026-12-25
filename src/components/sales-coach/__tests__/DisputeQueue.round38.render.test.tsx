// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";
import { DisputeQueue } from "../DisputeQueue";

/**
 * Supervisor round 38 and cross-exam round 38 on dispute replies: a queue read after a corrected score's lost reply
 * that a newer read replaced said "the queue was read again"; the held line stayed after the note changed; a failed
 * re-read advised reloading the page, which threw the note away. Also pinned: Correct and reply stays off once the
 * score moved, and Reply stays off when the reply after a correction got no answer.
 */
const base = { sessionId: "s1", repId: "rep1", actorId: "rep1", timestampS: 200, note: "I was confident.", filedAt: "2026-09-20T10:00:00.000Z", open: true, answer: null };
const A = { ...base, id: "d1", pitchId: "11111111-1111-4111-8111-111111111111", itemId: "deliv.tone", itemLabel: "Tone and certainty" };
const B = { ...base, id: "d2", pitchId: "22222222-2222-4222-8222-222222222222", itemId: "deliv.pace", itemLabel: "Pace and pausing" };
const QUEUE = "/api/coach/sales-session/pitch-score/disputes";
const OVERRIDE = "/api/coach/sales-session/pitch-score/override";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Opts = { override?: () => Promise<Response>; reply?: () => Promise<Response>; read?: (n: number) => Promise<Response> };
const lost = () => Promise.reject(new TypeError("Failed to fetch"));
const ok = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
function serve(o: Opts) {
  const seen = { reads: 0, posts: [] as string[] };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (init?.method === "POST") { seen.posts.push(url); return url === OVERRIDE ? (o.override ?? lost)() : (o.reply ?? lost)(); }
    if (url.startsWith(QUEUE)) { seen.reads += 1; return o.read ? o.read(seen.reads) : ok({ disputes: [A, B] }); }
    return ok({}, 404);
  }));
  return seen;
}
const notes = () => screen.getAllByLabelText(/Reply to this dispute/i) as HTMLTextAreaElement[];
const replies = () => screen.getAllByRole("button", { name: /^Reply( again anyway)?$/ }) as HTMLButtonElement[];
const corrects = () => screen.getAllByRole("button", { name: /Correct and reply/i }) as HTMLButtonElement[];
async function correctFirst() {
  render(<DisputeQueue />);
  await screen.findByText("Tone and certainty");
  fireEvent.change(notes()[0]!, { target: { value: "You were right" } });
  fireEvent.change(screen.getAllByLabelText(/correct it/i)[0]!, { target: { value: "hit" } });
  fireEvent.click(corrects()[0]!);
}

describe("DisputeQueue (round 38)", () => {
  it("a corrected score whose reply's read a newer read replaced says to check the queue, not that it was read", async () => {
    let releaseHeld: () => void = () => {};
    const seen = serve({
      override: () => ok({ ok: true }),
      read: async (n) => {
        if (n === 2) await new Promise<void>((r) => { releaseHeld = r; });
        return ok({ disputes: [A, B] });
      },
    });
    await correctFirst();
    await waitFor(() => expect(seen.reads).toBe(2));
    // The second card's lost reply starts a newer read while the first card's read is out.
    fireEvent.change(notes()[1]!, { target: { value: "Also listened" } });
    fireEvent.click(replies()[1]!);
    await waitFor(() => expect(seen.reads).toBe(3));
    await act(async () => { releaseHeld(); });
    const line = await screen.findByText(/Another read of the queue replaced the one for this reply: Try again reads it before replying, and\s+don't correct it again\./);
    expect(screen.queryByText(/the queue was read again/)).toBeNull();
    // Its Try again reads the queue for this card (sweep 2026-12-25): the read shows it open, so Reply again anyway is offered.
    await act(async () => { fireEvent.click(within(line.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(seen.reads).toBe(4));
    expect(await screen.findByText(/The score was corrected[\s\S]*still shows this dispute open/)).toBeTruthy();
    expect((screen.getAllByRole("button", { name: "Reply again anyway" })[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it("the held reply line goes once the note changes", async () => {
    serve({});
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "Listened back" } });
    fireEvent.click(replies()[0]!);
    await screen.findByText("The server did not answer, and the queue read just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway sends it once more.");
    fireEvent.change(notes()[0]!, { target: { value: "Listened back twice" } });
    expect(screen.queryByText(/the reply may have been saved|probably not saved/)).toBeNull();
    expect(replies()[0]!.disabled).toBe(false);
  });

  it("a failed re-read offers Try again, which reads the queue and keeps the note", async () => {
    const seen = serve({ read: (n) => (n === 2 ? ok({ error: "x" }, 500) : ok({ disputes: [A, B] })) });
    render(<DisputeQueue />);
    await screen.findByText("Tone and certainty");
    fireEvent.change(notes()[0]!, { target: { value: "Listened back" } });
    fireEvent.click(replies()[0]!);
    expect(await screen.findByText("The server did not answer, so the reply may have been saved, and the queue could not be read again. Try again to read it before replying again.")).toBeTruthy();
    expect(screen.queryByText(/Reload/)).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText("The server did not answer, and the queue read just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway sends it once more.")).toBeTruthy();
    expect(seen.reads).toBe(3);
    expect(notes()[0]!.value).toBe("Listened back");
    // A read that worked offers the same reply again, on purpose (sweep 2026-12-25).
    expect(replies()[0]!.textContent).toBe("Reply again anyway");
    expect(replies()[0]!.disabled).toBe(false);
  });

  it("corrected, the reply's read failed: Try again reads the queue and says it was read", async () => {
    serve({ override: () => ok({ ok: true }), read: (n) => (n === 2 ? ok({ error: "x" }, 500) : ok({ disputes: [A, B] })) });
    await correctFirst();
    expect(await screen.findByText(/and the queue could not be read again\. Try again to read it before replying, and\s+don't correct it again\./)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(/and the queue read\s+just now still shows this dispute open, so the reply was probably not saved/)).toBeTruthy();
  });

  it("once the score moved, Correct and reply stays off for those words even when the reply was refused", async () => {
    const seen = serve({ override: () => ok({ ok: true }), reply: () => ok({ error: "Reply too long." }, 400) });
    await correctFirst();
    expect(await screen.findByText(/The reply didn.t send/)).toBeTruthy();
    expect(corrects()[0]!.disabled).toBe(true);
    fireEvent.click(corrects()[0]!);
    expect(seen.posts.filter((u) => u === OVERRIDE)).toHaveLength(1);
  });

  it("corrected, then no answer to the reply and a read still showing it open: Reply again anyway sends the same reply once", async () => {
    const seen = serve({ override: () => ok({ ok: true }) });
    await correctFirst();
    expect(await screen.findByText(/The server did not answer the reply/)).toBeTruthy();
    await waitFor(() => expect(seen.reads).toBe(2));
    const again = screen.getByRole("button", { name: "Reply again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(seen.posts.filter((u) => u === QUEUE)).toHaveLength(2));
    expect(seen.posts.filter((u) => u === OVERRIDE)).toHaveLength(1);
  });

  it("corrected, then no answer to the reply and the queue could not be read: Reply stays off for that note", async () => {
    const seen = serve({ override: () => ok({ ok: true }), read: (n) => (n === 1 ? ok({ disputes: [A, B] }) : ok({ error: "x" }, 500)) });
    await correctFirst();
    expect(await screen.findByText(/the queue could not be read again/)).toBeTruthy();
    expect(replies()[0]!.disabled).toBe(true);
    expect(replies()[0]!.textContent).toBe("Reply");
    fireEvent.click(replies()[0]!);
    expect(seen.posts.filter((u) => u === QUEUE)).toHaveLength(1);
    fireEvent.change(notes()[0]!, { target: { value: "You were right, sorry" } });
    expect(replies()[0]!.disabled).toBe(false);
  });
});
