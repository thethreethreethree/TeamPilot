// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/**
 * Each forecast submission appends a row, so a second Save after an answer that never came sent the same forecast
 * twice (and showed a zero-change movement in its history). No answer, or a gateway page, now says it may have been
 * saved, reads the forecast again, keeps the amount, and holds Save until the amount changes (round 31).
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Post = "throw" | "gateway" | "refuse";
const mount = (post: Post, opts: { landed?: boolean; old?: boolean; readFails?: boolean } = {}) => {
  const st = { posts: 0, reads: 0 };
  const row = (createdAt: string) => ({ userId: "me", period: "2026-Q4", category: "commit", amount: 9000, createdAt });
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      if (String(init.body).includes("due_day")) return new Response(JSON.stringify({ ok: true }));
      st.posts += 1;
      if (post === "throw") throw new TypeError("Failed to fetch");
      if (post === "gateway") return new Response("<html>Bad gateway</html>", { status: 504 });
      return new Response(JSON.stringify({ error: "Forecasts are closed for this quarter." }), { status: 400 });
    }
    st.reads += 1;
    if (opts.readFails && st.posts > 0) return new Response("{}", { status: 500 });
    const submissions = [
      ...(opts.old ? [row("2026-11-01T00:00:00Z")] : []),
      ...(opts.landed && st.posts > 0 ? [row("2026-11-27T10:00:00Z")] : []),
    ];
    return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions, targets: [], canSetDue: true, dueWeekday: 1 }));
  }));
  render(<ForecastBoard deals={[]} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
  return st;
};

async function submit(amount: string) {
  fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: amount } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

describe("ForecastBoard: a forecast save with no answer", () => {
  // Round 37 (BROKEN 2): once the forecast read again does not show it, Save turns into a deliberate "Save again
  // anyway" (it no longer asks for the amount to be changed); a changed amount is a plain Save.
  it.each<Post>(["throw", "gateway"])("%s: reads again, keeps the amount, and offers Save again anyway when it is not there", async (kind) => {
    const st = mount(kind);
    await submit("9000");
    expect(await screen.findByText("The server did not answer, and this amount is not in the forecast read again, so it was probably not saved. Press Save again anyway to save it.")).toBeTruthy();
    expect(st.reads).toBeGreaterThanOrEqual(2);
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("9000");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9500" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save again anyway" }));
    await waitFor(() => expect(st.posts).toBe(2));
  });

  it("a re-read that shows a new row of this amount means it was saved: the editor closes", async () => {
    mount("throw", { landed: true });
    await submit("9000");
    expect(await screen.findByText("Saved $9,000. The answer was lost on the way back, but it is in the forecast.")).toBeTruthy();
    expect(screen.queryByLabelText("Amount")).toBeNull();
  });

  // Only new rows count as landed: an older submission of the same amount is not this save.
  it("an older submission of the same amount is not taken as this save", async () => {
    mount("throw", { old: true });
    // The Commit cell already shows the older $9,000, so it is opened by its amount, not by "Submit".
    fireEvent.click((await screen.findAllByRole("button", { name: "$9,000" }))[0]!);
    expect(screen.getByText(/Commit · 2026 Q4/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/so it was probably not saved/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save again anyway" })).toBeTruthy();
  });

  // Cross-exam round 39, D6: a failed read used to offer Save again anyway; now Save waits and Try again reads in place.
  it("a read that fails keeps Save waiting, with Try again", async () => {
    mount("throw", { readFails: true });
    await submit("9000");
    expect(await screen.findByText(/the forecast could not be read again\. Save waits, because pressing it again would add this amount twice if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Reload|reload/)).toBeNull();
  });

  // BROKEN 1: the reason is its own line, so another action that clears the message line does not take it away.
  it("the reason stays after a due-day change clears the message line", async () => {
    const st = mount("throw");
    await submit("9000");
    await screen.findByText(/so it was probably not saved/);
    const readsBefore = st.reads;
    fireEvent.change(screen.getByLabelText("Forecast due day"), { target: { value: "3" } });
    await waitFor(() => expect(st.reads).toBeGreaterThan(readsBefore));
    await waitFor(() => expect((screen.getByLabelText("Forecast due day") as HTMLSelectElement).disabled).toBe(false));
    expect(screen.getByText(/so it was probably not saved/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save again anyway" })).toBeTruthy();
  });

  it("a refusal says the route's sentence and does not hold Save", async () => {
    mount("refuse");
    await submit("9000");
    expect(await screen.findByText("Forecasts are closed for this quarter.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
