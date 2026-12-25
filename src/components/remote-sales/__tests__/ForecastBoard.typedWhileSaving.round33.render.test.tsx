// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/**
 * Supervisor round 33, broken 3 and 7, and cross-exam D2. A rep who corrected 15000 to 150000 while the save was out
 * lost the correction when it answered; with no answer, the hold landed on the correction, which was never sent; and a
 * save that answered with a failed read said so only inside the editor it had just closed.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

type Post = "ok" | "drop";
function mount(post: Post, rereadFails = false) {
  const st = { posts: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      st.posts += 1;
      await new Promise<void>((r) => { st.release = r; });
      if (post === "drop") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ ok: true }));
    }
    if (rereadFails && st.posts > 0) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
  }));
  render(<ForecastBoard deals={[]} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
  return st;
}
async function saveThenType(first: string, then: string) {
  fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: first } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: then } });
}

describe("ForecastBoard: an amount changed while the save is out", () => {
  it("a save that answers keeps the changed amount open and says the first one was saved", async () => {
    const st = mount("ok");
    await saveThenType("15000", "150000");
    await act(async () => { st.release(); });
    expect(await screen.findByText(/Saved \$15,000\. You changed it while it saved/)).toBeTruthy();
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("150000");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a save with no answer holds only what was sent, never the changed amount", async () => {
    const st = mount("drop");
    await saveThenType("15000", "150000");
    await act(async () => { st.release(); });
    expect(await screen.findByRole("button", { name: "Save" })).toBeTruthy();
    // The changed amount is not held: a plain Save. Typing back what was sent turns it into Save again anyway.
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.queryByText(/probably not saved|may have been saved/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "15000" } });
    expect(screen.getByRole("button", { name: "Save again anyway" })).toBeTruthy();
  });

  it("a save that answers with a failed read closes the editor and still says so", async () => {
    const st = mount("ok", true);
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await act(async () => { st.release(); });
    expect(await screen.findByText("Saved. The forecast could not be read again, so the board does not show the change yet.")).toBeTruthy();
    expect(screen.queryByLabelText("Amount")).toBeNull();
  });

  // Cross-exam round 35, D7: only the amount was compared, so a month changed while the save was out was reset when the
  // editor closed, and nothing was said.
  it("a month changed while the save is out keeps the editor open with the change", async () => {
    const st = mount("ok");
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: /Split by month/ }));
    fireEvent.change(screen.getByLabelText("Oct amount"), { target: { value: "900" } });
    fireEvent.change(screen.getByLabelText("Nov amount"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Dec amount"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.change(screen.getByLabelText("Dec amount"), { target: { value: "100" } });
    await act(async () => { st.release(); });
    expect(await screen.findByText(/Saved \$900\. You changed it while it saved/)).toBeTruthy();
    expect((screen.getByLabelText("Dec amount") as HTMLInputElement).value).toBe("100");
  });
});
