// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/**
 * Supervisor round 32: after a save with no answer, the line said "The forecast was read again" even when that read
 * failed, and the failed read replaced the whole board (the editor with the typed amount included). The board stays,
 * the line says the read failed, and the read count is pinned to grow (cross-exam survivor FB5).
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function mount(rereadFails: boolean) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    st.reads += 1;
    if (rereadFails && st.posts > 0) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
  }));
  render(<ForecastBoard deals={[]} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
  return st;
}

async function submit(amount: string) {
  fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: amount } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

// Cross-exam round 34 survivor (FB quietOnSaved): a save that went in, followed by a failed read, had no test.
describe("ForecastBoard: the read after a save that went in", () => {
  it("fails: it says it was saved and could not be read again, and the board stays", async () => {
    let posted = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posted += 1; return new Response(JSON.stringify({ ok: true })); }
      if (posted > 0) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
    }));
    render(<ForecastBoard deals={[]} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    await submit("9000");
    expect(await screen.findByText("Saved. The forecast could not be read again, so the board does not show the change yet.")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the forecast/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Submit" }).length).toBeGreaterThan(0);
  });
});

describe("ForecastBoard: the read after a save with no answer", () => {
  it("fails: the board and the typed amount stay, and the line says it could not be read", async () => {
    mount(true);
    await submit("9000");
    expect(await screen.findByText(/and the forecast could not be read again/)).toBeTruthy();
    expect(screen.queryByText(/read again, so it was probably not saved/)).toBeNull();
    expect(screen.queryByText(/Couldn.t load the forecast/)).toBeNull();
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("9000");
    // Cross-exam round 39, D6: a read that failed keeps Save waiting (it no longer offers Save again anyway).
    expect(screen.queryByRole("button", { name: "Save again anyway" })).toBeNull();
  });

  it("works: the forecast is read once more than before the save", async () => {
    const st = mount(false);
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    const before = st.reads;
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/is not in the forecast read again/)).toBeTruthy();
    expect(st.reads).toBe(before + 1);
  });
});
