// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act, within } from "@testing-library/react";

/**
 * Review round 41 on saving a search with no answer.
 *  · D8: pressed while the saved searches were still being read, the empty list was taken as "none before", so a
 *    matching search already there was taken for this press and the name cleared. It is "unclear" now.
 *  · SRCH2: a matching search listed before the press is not this press: the re-read showing only it is "not saved".
 *  · SRCH3: the saved list's own Try again settles a save waiting on a failed read.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Rep", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/dashboard/remote-sales/search" }));
import SearchCallsPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const MINE = { id: "s1", name: "Price talk", query: "grade=missed", following: false, newCount: 0, newCapped: false, mine: true, shared: false, sharedBy: null };
const NOT_SAVED = /this search is not in your saved searches read just now, so it was probably not saved/;

function serve(lists: Array<"hold" | "fail" | unknown[]>) {
  const st = { posts: 0, reads: 0, release: () => {} };
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (u === "/api/coach/remote/saved-searches" && init?.method === "POST") { st.posts++; throw new TypeError("Failed to fetch"); }
    if (u === "/api/coach/remote/saved-searches") {
      const l = lists[Math.min(st.reads++, lists.length - 1)]!;
      if (l === "hold") { await new Promise<void>((r) => { st.release = r; }); return new Response(JSON.stringify({ available: true, searches: [MINE] })); }
      if (l === "fail") return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ available: true, searches: l }));
    }
    return new Response(JSON.stringify({ rows: [], trackers: [], members: [], categories: [] }));
  }));
  return st;
}
async function pressSave() {
  render(<SearchCallsPage />);
  const name = (await screen.findByLabelText("Saved search name")) as HTMLInputElement;
  fireEvent.change(name, { target: { value: "Price talk" } });
  fireEvent.click(screen.getByRole("button", { name: "Save search" }));
  return name;
}

describe("Search, saving with no answer, review round 41", () => {
  it("D8: pressed while the first read is on its way, a matching search read after is 'unclear', and the name stays", async () => {
    const st = serve(["hold", [MINE]]);
    const name = await pressSave();
    expect(await screen.findByText(/which may be this press or an earlier one\. Press Save again anyway only if it is not this press/)).toBeTruthy();
    expect(name.value).toBe("Price talk");
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
    expect(screen.getByRole("button", { name: "Save again anyway" })).toBeTruthy();
    await act(async () => { st.release(); });
    expect(st.posts).toBe(1);
  });

  it("SRCH2: a matching search listed before the press is not counted as this one", async () => {
    serve([[MINE]]);
    render(<SearchCallsPage />);
    await screen.findByRole("button", { name: "Price talk" });
    const name = screen.getByLabelText("Saved search name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Price talk" } });
    fireEvent.click(screen.getByRole("button", { name: "Save search" }));
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    expect(name.value).toBe("Price talk");
  });

  it("SRCH3: the saved list's Try again settles a save waiting on a failed read", async () => {
    const st = serve([[], "fail", []]);
    await pressSave();
    const left = await screen.findByText(/Couldn.t load your saved searches\./);
    await screen.findByText(/your saved searches could not be read again/);
    await act(async () => { fireEvent.click(within(left.closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" })); });
    expect(await screen.findByText(NOT_SAVED)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save again anyway" })).toBeTruthy());
    expect(st.posts).toBe(1);
  });
});
