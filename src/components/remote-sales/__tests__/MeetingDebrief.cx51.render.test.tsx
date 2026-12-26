// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MeetingDebrief } from "../MeetingDebrief";

/** Action Mode edits (2026-12-15): the rep writes how the meeting went, presses Enter, and reads the coach's feedback. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 50): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});


import { keepRun as keepRunCx } from "@/lib/http/heldRunStore";
import { markLost as markLostCx, startLostRun as startLostRunCx } from "@/lib/http/lostAnswer";
describe("cx51: a kept send whose words are saved but whose feedback is not", () => {
  it("B12: stays held with the stopped line (the run may still be writing the feedback)", async () => {
    const WORDS = "They liked the price lock a lot.";
    keepRunCx("meeting-debrief:s1", WORDS, markLostCx(startLostRunCx(60), 504));
    vi.stubGlobal("fetch", vi.fn(() => json({ debrief: WORDS, feedback: null, isOwner: true })));
    render(<MeetingDebrief sessionId="s1" />);
    fireEvent.click(screen.getByRole("button", { name: "Expand Meeting Debrief" }));
    expect(await screen.findByText(/^Getting feedback stopped before it finished/)).toBeTruthy();
    expect(window.sessionStorage.length).toBe(1);
  });
});
