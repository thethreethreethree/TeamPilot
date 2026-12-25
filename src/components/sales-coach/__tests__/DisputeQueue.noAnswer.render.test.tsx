// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { DisputeQueue } from "../DisputeQueue";

/**
 * A reply or correction whose answer never arrived (2026-12-24) said "That didn't save. Nothing was recorded — please
 * try again." It may have saved: a second reply goes on record, and a second correction is a second logged override on
 * a score that already moved. Now it says it may have saved, reads the queue again without clearing the typed note,
 * and a correction that may have landed sends no reply.
 */
const OPEN = {
  id: "d1",
  pitchId: "11111111-1111-4111-8111-111111111111",
  sessionId: "s1",
  repId: "rep1",
  actorId: "rep1",
  itemId: "deliv.tone",
  itemLabel: "Tone and certainty",
  timestampS: 200,
  note: "I was confident the whole way through.",
  filedAt: "2026-09-20T10:00:00.000Z",
  open: true,
  answer: null,
};
// A second dispute that only the read after the write finds, so a test can see which list is on screen.
const OTHER = { ...OPEN, id: "d2", pitchId: "22222222-2222-4222-8222-222222222222", itemId: "deliv.pace", itemLabel: "Pace and pausing" };
const QUEUE = "/api/coach/sales-session/pitch-score/disputes";
const OVERRIDE = "/api/coach/sales-session/pitch-score/override";

type Answer = () => Promise<Response>;
let reply: Answer;
let override: Answer;
let reads = 0;
let readFails: false | "lost" | "500" = false;
const posts: string[] = [];
const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const lost: Answer = () => Promise.reject(new TypeError("Failed to fetch"));

beforeEach(() => {
  reads = 0;
  readFails = false;
  posts.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: { method?: string }) => {
      if (init?.method === "POST") {
        posts.push(url);
        return url === OVERRIDE ? override() : reply();
      }
      if (url.startsWith(QUEUE)) {
        reads += 1;
        if (readFails === "lost" && reads > 1) return Promise.reject(new TypeError("Failed to fetch"));
        if (readFails === "500" && reads > 1) return ok({ error: "x" }, 500);
        return ok({ disputes: reads > 1 ? [OPEN, OTHER] : [OPEN] });
      }
      return ok({}, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  render(<DisputeQueue />);
  await screen.findByText(/disputed/);
  fireEvent.change(screen.getByLabelText(/Reply to this dispute/i), { target: { value: "Listened back" } });
}
// The first card's note: the read after a write can add a second card below it.
const note = () => (screen.getAllByLabelText(/Reply to this dispute/i)[0] as HTMLTextAreaElement).value;

describe("dispute reply with no answer", () => {
  it("says it may have been saved, reads the queue again, keeps the note", async () => {
    reply = lost;
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText("The server did not answer, and the queue read just now still shows this dispute open, so the reply was probably not saved: pressing Reply again anyway sends it once more.")).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.getByText("Pace and pausing")).toBeTruthy();
    expect(note()).toBe("Listened back");
    expect(screen.queryByText(/Nothing was recorded/)).toBeNull();
  });

  it("a gateway page with no sentence reads the same", async () => {
    reply = () => Promise.resolve(new Response("<html>502</html>", { status: 502 }));
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText(/the reply was probably not saved/)).toBeTruthy();
  });

  it.each(["lost", "500"] as const)("a quiet read that fails (%s) keeps the list and the note", async (how) => {
    reply = lost;
    readFails = how;
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText("The server did not answer, so the reply may have been saved, and the queue could not be read again. Try again to read it before replying again.")).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(screen.queryByText(/was read again/)).toBeNull();
    expect(screen.getByText("Tone and certainty")).toBeTruthy();
    expect(note()).toBe("Listened back");
  });

  it("signed out says the sign-in has ended, and that nothing was recorded", async () => {
    reply = () => ok({ error: "Unauthorized" }, 401);
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText("Your sign-in has ended. Sign in again. Nothing was recorded.")).toBeTruthy();
  });
});

describe("correction with no answer", () => {
  const correct = () => {
    fireEvent.change(screen.getByLabelText(/correct it/i), { target: { value: "hit" } });
    fireEvent.click(screen.getByRole("button", { name: /Correct and reply/i }));
  };

  it("says the score may have been corrected, sends no reply, reads again, keeps the note", async () => {
    override = lost;
    reply = () => ok({ ok: true });
    await open();
    correct();
    expect(await screen.findByText("The server did not answer, so the score may have been corrected. The queue was read again, but it does not show scores: check the call's score, and press Correct and reply again anyway only if it was not corrected, since each correction is logged.")).toBeTruthy();
    expect(posts).toEqual([OVERRIDE]);
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.getByText("Pace and pausing")).toBeTruthy();
    expect(note()).toBe("Listened back");
  });

  it("no answer and a re-read that fails: says the queue could not be read, and keeps the list and the note", async () => {
    override = lost;
    reply = () => ok({ ok: true });
    readFails = "lost";
    await open();
    correct();
    expect(await screen.findByText("The server did not answer, so the score may have been corrected, and the queue could not be read again. Try again to read it, and check the call's score before correcting it again.")).toBeTruthy();
    expect(posts).toEqual([OVERRIDE]);
    expect(screen.getByText("Tone and certainty")).toBeTruthy();
    expect(screen.queryByText("Pace and pausing")).toBeNull();
    expect(note()).toBe("Listened back");
  });

  it("a 5xx with no sentence reads the same", async () => {
    override = () => ok({}, 503);
    reply = () => ok({ ok: true });
    await open();
    correct();
    expect(await screen.findByText(/the score may have been corrected/)).toBeTruthy();
    expect(posts).toEqual([OVERRIDE]);
  });

  it("a refusal with a sentence says it and that nothing was recorded", async () => {
    override = () => ok({ error: "That item is not in the current rubric." }, 422);
    await open();
    correct();
    expect(await screen.findByText("That item is not in the current rubric. Nothing was recorded.")).toBeTruthy();
  });

  it("corrected, then the reply's answer was lost: says the reply may have been saved, never to correct again", async () => {
    override = () => ok({ ok: true });
    reply = lost;
    await open();
    correct();
    expect(await screen.findByText(/server did not answer the reply, and the queue read\s+just now still shows this dispute open, so the reply was probably not saved/)).toBeTruthy();
    expect(screen.getByText(/Don't correct it again/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
  });

  it("corrected, then the reply's answer was lost and the queue could not be read: says so, never that it was read", async () => {
    override = () => ok({ ok: true });
    reply = lost;
    readFails = "500";
    await open();
    correct();
    expect(await screen.findByText(/so it may have\s+been saved, and the queue could not be read again\. Try again to read it before replying, and\s+don't correct it again\./)).toBeTruthy();
    expect(screen.queryByText(/was read again/)).toBeNull();
    expect(screen.getByText("Tone and certainty")).toBeTruthy();
  });

  it("corrected, then the reply was refused: says just reply", async () => {
    override = () => ok({ ok: true });
    reply = () => ok({ error: "nope" }, 400);
    await open();
    correct();
    expect(await screen.findByText(/The reply didn.t send/)).toBeTruthy();
    expect(reads).toBe(1);
  });
});
