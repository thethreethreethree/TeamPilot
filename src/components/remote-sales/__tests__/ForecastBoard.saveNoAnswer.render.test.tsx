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
const mount = (post: Post) => {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      if (post === "throw") throw new TypeError("Failed to fetch");
      if (post === "gateway") return new Response("<html>Bad gateway</html>", { status: 504 });
      return new Response(JSON.stringify({ error: "Forecasts are closed for this quarter." }), { status: 400 });
    }
    st.reads += 1;
    return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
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
  it.each<Post>(["throw", "gateway"])("%s: says it may have been saved, reads again, keeps the amount, holds Save until it changes", async (kind) => {
    const st = mount(kind);
    await submit("9000");
    expect(await screen.findByText(/may have been saved\. The forecast was read again/)).toBeTruthy();
    expect(st.reads).toBeGreaterThanOrEqual(2);
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("9000");
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(st.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9500" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(st.posts).toBe(2));
  });

  it("a refusal says the route's sentence and does not hold Save", async () => {
    mount("refuse");
    await submit("9000");
    expect(await screen.findByText("Forecasts are closed for this quarter.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
