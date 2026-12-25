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
  // Supervisor round 37: Start used to wait until a fact changed, so the same true competition could never be set up.
  it("not in the list read again: Start turns into a deliberate Start again anyway with its reason; a change brings back Start", async () => {
    const st = serve([]);
    await startOne("Winter push");
    const line = await screen.findByText("The server did not answer, and this competition is not in the list read again, so it was probably not set up. Press Start again anyway to set it up.");
    expect(line.getAttribute("role")).toBe("status");
    expect(st.reads).toBe(2);
    expect(screen.queryByRole("button", { name: "Start competition" })).toBeNull();
    const again = screen.getByRole("button", { name: "Start again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(st.posts).toBe(2));
    await screen.findByRole("button", { name: "Start again anyway" });
    fireEvent.change(screen.getByPlaceholderText("December sprint"), { target: { value: "Winter push 2" } });
    expect(screen.getByRole("button", { name: "Start competition" })).toBeTruthy();
    expect(screen.queryByText(/not in the list read again/)).toBeNull();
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

  const today = new Date();
  const startsAt = new Date(`${today.toLocaleDateString("en-CA")}T00:00:00`).toISOString();
  const endsAt = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 8).toISOString();
  const comp = (id: string, status = "live") => ({ id, title: "Winter push", measure: "points", prize: null, status, oneOnOne: false, canCancel: true, startsAt, endsAt,
    sideA: { name: "Team A", reps: [] }, sideB: { name: "Team B", reps: [] }, results: null, capped: false, scoresHidden: false });

  // Cross-exam round 37: nothing failed when an old competition with the same name and days counted as this press.
  it("an old competition with the same name and days is not counted as this one", async () => {
    const old = comp("c-old");
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ...base, competitions: [old] }));
    }));
    await startOne("Winter push");
    expect(await screen.findByText(/not in the list read again/)).toBeTruthy();
    expect(screen.getByRole("form", { name: "New competition" })).toBeTruthy();
  });

  // Cross-exam round 37, D8: a re-read that the live refresh took over said "the list could not be read again".
  it("a re-read taken over by a newer read uses the newer read's answer", async () => {
    const live = comp("c-live");
    let posted = false;
    let releaseFirst: () => void = () => {};
    let readsAfter = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posted = true;
        throw new TypeError("Failed to fetch");
      }
      if (posted && readsAfter++ === 0) await new Promise<void>((r) => { releaseFirst = r; });
      return new Response(JSON.stringify({ ...base, competitions: [live] }));
    }));
    await startOne("Winter push");
    await waitFor(() => expect(readsAfter).toBe(1));
    // The live refresh starts a newer read while the re-read is out.
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(readsAfter).toBe(2));
    releaseFirst();
    expect(await screen.findByText(/not in the list read again/)).toBeTruthy();
    expect(screen.queryByText(/could not be read again/)).toBeNull();
  });
});
