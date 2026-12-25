// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RemoteCompetition } from "../RemoteCompetition";

/**
 * Round 36: setting up a competition with no answer said it may have gone through and left Start live with the same
 * form, so one more press gave the team two. The list is read again: a new competition with this name and these days
 * closes the form; otherwise Start waits until something in the form changes.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const base = { isManager: true, names: {}, people: [{ id: "r1", name: "Rae" }], meId: "me" };

function serve(afterWrite: unknown[]) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      throw new TypeError("Failed to fetch");
    }
    st.reads += 1;
    return new Response(JSON.stringify({ ...base, competitions: st.posts > 0 ? afterWrite : [] }));
  }));
  return st;
}
async function startOne(name: string) {
  render(<RemoteCompetition />);
  fireEvent.click(await screen.findByRole("button", { name: "New competition" }));
  fireEvent.change(screen.getByPlaceholderText("December sprint"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Start competition" }));
}

describe("Competition: setting one up with no answer", () => {
  it("holds Start while the form is the one sent, says so, and a change frees it", async () => {
    const st = serve([]);
    await startOne("Winter push");
    expect(await screen.findByText("The server did not answer, so the competition may have been set up. Check the list, then change something here to set it up again.")).toBeTruthy();
    expect(st.reads).toBe(2);
    const start = screen.getByRole("button", { name: "Start competition" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("December sprint"), { target: { value: "Winter push 2" } });
    expect(start.disabled).toBe(false);
  });

  it("a re-read that shows the new competition means it was set up: the form closes", async () => {
    const today = new Date();
    const startsAt = new Date(`${today.toLocaleDateString("en-CA")}T00:00:00`).toISOString();
    const endsAt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 8).toISOString();
    const made = { id: "c9", title: "Winter push", measure: "points", prize: null, status: "live", oneOnOne: false, canCancel: true, startsAt, endsAt,
      sideA: { name: "Team A", reps: [] }, sideB: { name: "Team B", reps: [] }, results: null, capped: false, scoresHidden: false };
    serve([made]);
    await startOne("Winter push");
    await waitFor(() => expect(screen.queryByRole("form", { name: "New competition" })).toBeNull());
    expect(await screen.findByText("Winter push")).toBeTruthy();
    expect(screen.queryByText(/may have been set up/)).toBeNull();
  });
});
