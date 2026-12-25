// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RemoteCompetition } from "../RemoteCompetition";

/**
 * Cross-exam round 39, D6: a set-up with no answer whose list re-read failed offered "Start again anyway". Now Start
 * waits, and Try again reads the list in place; "again anyway" comes only after a read that worked shows nothing.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const base = { isManager: true, names: {}, people: [{ id: "r1", name: "Rae" }], meId: "me" };
const today = new Date();
const startsAt = new Date(`${today.toLocaleDateString("en-CA")}T00:00:00`).toISOString();
const endsAt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 8).toISOString();
const made = { id: "c9", title: "Winter push", measure: "points", prize: null, status: "live", oneOnOne: false, canCancel: true, startsAt, endsAt,
  sideA: { name: "Team A", reps: [] }, sideB: { name: "Team B", reps: [] }, results: null, capped: false, scoresHidden: false };

function serve(after: Array<"fail" | unknown[]>, first: unknown[] = []) {
  const st = { posts: 0, after: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    const l = st.posts === 0 ? first : after[Math.min(st.after++, after.length - 1)]!;
    if (l === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ ...base, competitions: l }));
  }));
  return st;
}
async function startOne() {
  render(<RemoteCompetition />);
  fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
  fireEvent.change(screen.getByPlaceholderText("December sprint"), { target: { value: "Winter push" } });
  fireEvent.click(screen.getByRole("button", { name: "Start competition" }));
}
const heldTry = () => {
  const line = screen.getByText(/Start waits, because pressing it again/).closest("[role=alert]") as HTMLElement;
  return Array.from(line.querySelectorAll("button")).find((b) => b.textContent === "Try again")!;
};

describe("Competition, cross-exam round 39", () => {
  it("D6: a failed re-read keeps Start off, with no again-anyway", async () => {
    serve(["fail"]);
    await startOne();
    expect(await screen.findByText(/the list could not be read again\. Start waits, because pressing it again would set up a second one if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "Start competition" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("D6: Try again whose read shows nothing offers Start again anyway", async () => {
    const st = serve(["fail", []]);
    await startOne();
    await screen.findByText(/Start waits/);
    fireEvent.click(heldTry());
    expect(await screen.findByText(/so it was probably not set up\. Press Start again anyway/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Start again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(st.posts).toBe(1);
  });

  it("D6: Try again whose read shows the competition closes the form", async () => {
    serve(["fail", [made]]);
    await startOne();
    await screen.findByText(/Start waits/);
    fireEvent.click(heldTry());
    await waitFor(() => expect(screen.queryByRole("form", { name: "New competition" })).toBeNull());
  });

  // Review round 41, RC2: an older competition with this name and these days, listed before the press, is not this one.
  it("an older competition with the same name and days, listed before the press, does not close the form", async () => {
    serve([[made]], [made]);
    await startOne();
    expect(await screen.findByText(/so it was probably not set up\. Press Start again anyway/)).toBeTruthy();
    expect(screen.getByRole("form", { name: "New competition" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Start again anyway" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
