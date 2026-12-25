// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/**
 * A save that cannot reach the server, or gets an HTML error page back, says so (2026-12-15).
 * The old code read `await res.json()` with no catch: a dropped connection made the click do nothing at all.
 */

const toastError = vi.fn();
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: toastError, warn: vi.fn() }) }));

import ReportsPage from "../page";

let reads = 0;
function stubFetch(save: "network" | "html" | "refused") {
  reads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        if (save === "network") throw new TypeError("Failed to fetch");
        if (save === "refused") return new Response("<html>Forbidden</html>", { status: 403 });
        return new Response("<html>504 Gateway Timeout</html>", { status: 504 });
      }
      reads += 1;
      return new Response(JSON.stringify({ reports: [] }), { status: 200 });
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastError.mockReset();
});

async function clickSave() {
  render(<ReportsPage />);
  const input = await screen.findByPlaceholderText("Monthly burn");
  fireEvent.change(input, { target: { value: "Burn" } });
  fireEvent.click(screen.getByRole("button", { name: /save/i }));
}

describe("Finance reports — a failed save is said", () => {
  // A save whose answer was lost may have been made: it is not called a failure, and the list is read again so the
  // person sees whether it is there before saving a second copy (2026-12-24 sendJson sweep).
  it("the connection drops: the save may have gone through, and the list is read again", async () => {
    stubFetch("network");
    await clickSave();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/may have gone through/i)));
    await waitFor(() => expect(reads).toBeGreaterThanOrEqual(2));
  });
  it("a gateway page comes back: the same", async () => {
    stubFetch("html");
    await clickSave();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/may have gone through/i)));
  });
  it("a refusal with no sentence: the page's own wording shows", async () => {
    stubFetch("refused");
    await clickSave();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Could not save the report."));
  });
});

describe("Finance reports — a double-click saves once", () => {
  it("two quick clicks send one POST, and the button is disabled while it runs", async () => {
    let release!: () => void;
    const posts: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push(init.body);
          await new Promise<void>((r) => (release = r));
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ reports: [] }), { status: 200 });
      }),
    );
    render(<ReportsPage />);
    const input = await screen.findByPlaceholderText("Monthly burn");
    fireEvent.change(input, { target: { value: "Burn" } });
    const save = screen.getByRole("button", { name: /save/i });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(true));
    expect(posts).toHaveLength(1);
    release();
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
    expect(posts).toHaveLength(1);
  });
});


describe("Finance reports — a refresh after a save that fails is said (review 2026-12-15)", () => {
  // 2026-12-24: the list stays on screen and the banner says it may be out of date, instead of the whole page turning
  // into the could-not-load panel. What 2026-12-15 forbade, keeping the old list WITHOUT a word, is still refused.
  it("the save lands but the list can't be re-read: the page says so above the list it last loaded", async () => {
    let gets = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }), { status: 200 });
        // Only the reports list read counts: the schedule section's own reads (roles, team, schedules) are not it.
        if (url === "/api/finance/reports" && ++gets > 1) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ reports: [] }), { status: 200 });
      }),
    );
    await clickSave();
    // By its words: the schedule section has its own alert, and this test is about the page's.
    expect(await screen.findByText(/Could not load reports: the last refresh did not finish\. What is shown is from the last load and may be out of date/)).toBeTruthy();
    expect(screen.getByPlaceholderText("Monthly burn")).toBeTruthy();
  });
});
