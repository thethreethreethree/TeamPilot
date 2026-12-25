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
        return ok({ disputes: [OPEN] });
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
const note = () => (screen.getByLabelText(/Reply to this dispute/i) as HTMLTextAreaElement).value;

describe("dispute reply with no answer", () => {
  it("says it may have been saved, reads the queue again, keeps the note", async () => {
    reply = lost;
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText(/the reply may have been saved/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(note()).toBe("Listened back");
    expect(screen.queryByText(/Nothing was recorded/)).toBeNull();
  });

  it("a gateway page with no sentence reads the same", async () => {
    reply = () => Promise.resolve(new Response("<html>502</html>", { status: 502 }));
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText(/the reply may have been saved/)).toBeTruthy();
  });

  it.each(["lost", "500"] as const)("a quiet read that fails (%s) keeps the list and the note", async (how) => {
    reply = lost;
    readFails = how;
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText(/the reply may have been saved/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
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
    expect(await screen.findByText(/the score may have been corrected/)).toBeTruthy();
    expect(posts).toEqual([OVERRIDE]);
    await waitFor(() => expect(reads).toBe(2));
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
    expect(await screen.findByText(/server did not answer the reply, so it may have/)).toBeTruthy();
    expect(screen.getByText(/don't correct it again/)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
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
