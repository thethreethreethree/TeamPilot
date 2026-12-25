// @vitest-environment jsdom
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, within } from "@testing-library/react";
import { StandardSessionsManagerView, DELETE_NO_ANSWER_UNREAD } from "../StandardSessionsManagerView";

/** Review round 42: the delete line's Try again, failing again, left the same sentence; it now says so. */
const MEMBERS = [{ id: "rep-a", fullName: "Knute Knudtson", companyRole: "staff", salesCoachRole: "staff" }];
const SESSION = { id: "s1", clientLabel: "Mrs Patel, 14 Oak Road", startedAt: "2026-09-01T10:00:00.000Z", status: "reviewed", hasAudio: true, saved: false };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("D5: a Try again whose read fails again says it still did not load", async () => {
  let reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    if (u.includes("delete-recording")) throw new TypeError("Failed to fetch");
    if (u.includes("rep-activity")) {
      reads += 1;
      if (reads > 1) throw new TypeError("Failed to fetch");
      return { ok: true, status: 200, json: async () => ({ sessions: [SESSION], savingAvailable: true, windowDays: 30 }) };
    }
    if (u.includes("team-activity")) return { ok: true, status: 200, json: async () => ({ byAgent: {}, windowDays: 30 }) };
    return { ok: true, status: 200, json: async () => ({ members: MEMBERS, isManager: true }) };
  }));
  render(<StandardSessionsManagerView fallback={<div>rep self-view</div>} />);
  fireEvent.click(await waitFor(() => screen.getByText(/Knute Knudtson/)));
  await waitFor(() => screen.getByText(/Mrs Patel/));
  fireEvent.click(screen.getByLabelText(/Delete the recording of Mrs Patel/i));
  fireEvent.click(screen.getByText("Delete"));
  const line = await screen.findByText((_t, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(DELETE_NO_ANSWER_UNREAD));
  expect(line.textContent).not.toContain("It still did not load.");
  fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(reads).toBe(3));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("It still did not load."));
});
