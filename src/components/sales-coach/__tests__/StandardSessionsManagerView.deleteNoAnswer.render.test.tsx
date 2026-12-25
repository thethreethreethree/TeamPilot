// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within } from "@testing-library/react";
import { StandardSessionsManagerView, DELETE_NO_ANSWER, DELETE_NO_ANSWER_UNREAD } from "../StandardSessionsManagerView";

/**
 * Deleting a recording with no answer, or behind a gateway page with no sentence: the audio may be gone, so the screen
 * never says "Nothing was changed"; it reads the list again and the row shows whether the recording is still there.
 */
const MEMBERS = [{ id: "rep-a", fullName: "Knute Knudtson", companyRole: "staff", salesCoachRole: "staff" }];
const SESSION = { id: "s1", clientLabel: "Mrs Patel, 14 Oak Road", startedAt: "2026-09-01T10:00:00.000Z", status: "reviewed", hasAudio: true, saved: false };

function serve(del: "throw" | { status: number; body: unknown }, audioAfter: boolean, failReads: number[] = []) {
  const st = { activityReads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u.includes("delete-recording")) {
      if (del === "throw") throw new TypeError("Failed to fetch");
      return { ok: false, status: del.status, json: async () => del.body };
    }
    if (u.includes("rep-activity")) {
      st.activityReads++;
      if (failReads.includes(st.activityReads)) throw new TypeError("Failed to fetch");
      const hasAudio = st.activityReads === 1 ? true : audioAfter;
      return { ok: true, status: 200, json: async () => ({ sessions: [{ ...SESSION, hasAudio }], savingAvailable: true, windowDays: 30 }) };
    }
    if (u.includes("team-activity")) return { ok: true, status: 200, json: async () => ({ byAgent: {}, windowDays: 30 }) };
    return { ok: true, status: 200, json: async () => ({ members: MEMBERS, isManager: true }) };
  }));
  return st;
}
async function deleteIt() {
  render(<StandardSessionsManagerView fallback={<div>rep self-view</div>} />);
  fireEvent.click(await waitFor(() => screen.getByText(/Knute Knudtson/)));
  await waitFor(() => screen.getByText(/Mrs Patel/));
  fireEvent.click(screen.getByLabelText(/Delete the recording of Mrs Patel/i));
  fireEvent.click(screen.getByText("Delete"));
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("deleting a recording with no answer", () => {
  it.each([["a dropped connection", "throw" as const], ["a gateway page", { status: 504, body: {} }]])("%s: never says nothing changed, and reads the list again", async (_l, answer) => {
    const st = serve(answer, true);
    await deleteIt();
    expect(await screen.findByText(DELETE_NO_ANSWER)).toBeTruthy();
    expect(screen.queryByText(/Nothing was changed/)).toBeNull();
    await waitFor(() => expect(st.activityReads).toBeGreaterThanOrEqual(2));
  });
  it("a delete that did land shows the row without its recording after the re-read", async () => {
    serve("throw", false);
    await deleteIt();
    await waitFor(() => expect(screen.getByText(/no recording/)).toBeTruthy());
  });
  it("a refusal with the route's own sentence keeps it", async () => {
    serve({ status: 409, body: { error: "This recording's location couldn't be read. Ask support to look at it." } }, true);
    await deleteIt();
    expect(await screen.findByText(/location couldn't be read/)).toBeTruthy();
  });
  it("a re-read that also fails keeps the row on screen and says the list could not be read again", async () => {
    const st = serve("throw", false, [2]);
    await deleteIt();
    expect(await screen.findByText((_c, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(DELETE_NO_ANSWER_UNREAD))).toBeTruthy();
    expect(DELETE_NO_ANSWER_UNREAD).toMatch(/Press Try again to read it/);
    expect(st.activityReads).toBe(2);
    expect(screen.getByText(/Mrs Patel/)).toBeTruthy();
    expect(screen.queryByText(DELETE_NO_ANSWER)).toBeNull();
    expect(screen.queryByText(/Couldn't load this rep/)).toBeNull();
  });
});

// Sweep 2026-12-25: the line said to reload the page, which lost the rep being looked at. Try again reads in place.
describe("Try again after the read following a lost delete failed", () => {
  const unread = () => screen.findByText((_c, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(DELETE_NO_ANSWER_UNREAD));
  it("a read that works settles the line and the row shows the recording is gone", async () => {
    const st = serve("throw", false, [2]);
    await deleteIt();
    const line = await unread();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(st.activityReads).toBe(3));
    expect(await screen.findByText(DELETE_NO_ANSWER)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByText(/no recording/)).toBeTruthy();
  });
  it("a read that fails again keeps the line and Try again", async () => {
    const st = serve("throw", false, [2, 3]);
    await deleteIt();
    const line = await unread();
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(st.activityReads).toBe(3));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reading…" })).toBeNull());
    expect(within(await unread()).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(DELETE_NO_ANSWER)).toBeNull();
  });
});

describe("a rep's activity that could not be read", () => {
  it("offers Try again, and the list shows once the read works", async () => {
    serve("throw", true, [1]);
    render(<StandardSessionsManagerView fallback={<div>rep self-view</div>} />);
    fireEvent.click(await waitFor(() => screen.getByText(/Knute Knudtson/)));
    expect(await screen.findByText(/Couldn't load this rep's activity/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText(/Mrs Patel/)).toBeTruthy();
  });
});
