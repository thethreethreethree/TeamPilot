// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 39 on adding a requirement with no answer.
 *  · D6: a failed re-read offered Add again anyway; now Add waits and Try again reads the list in place.
 *  · Survivor 7: the list never loaded before the press and the re-read shows a matching requirement: that is "may be
 *    this press or an earlier one", never "probably not saved".
 */
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }) }));

import CoveragePage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const MADE = { id: "r9", appliesTo: "day", minHeadcount: 2, minByRole: {}, timeWindow: null };

/** List reads in order ("fail" or the requirements; the last repeats). Every POST gets no answer. */
function serve(lists: Array<"fail" | unknown[]>) {
  const seen = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
    const l = lists[Math.min(seen.reads++, lists.length - 1)]!;
    if (l === "fail") return { ok: false, status: 500, json: async () => ({ error: "x" }) };
    return { ok: true, status: 200, json: async () => ({ requirements: l, gaps: [] }) };
  }));
  return seen;
}
async function add(firstLoaded: RegExp) {
  render(<CoveragePage />);
  await screen.findByText(firstLoaded);
  fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
}

describe("Coverage, cross-exam round 39", () => {
  it("survivor 7: list never loaded, the re-read shows a matching requirement: says it may be this press, not 'probably not saved'", async () => {
    serve(["fail", [MADE]]);
    await add(/Couldn't load coverage requirements/);
    expect((await screen.findByText(/a matching requirement shows in the list below, which may be this press or an earlier one/)).getAttribute("role")).toBe("status");
    expect(screen.queryByText(/probably not saved/)).toBeNull();
    expect(screen.getByText(/it adds it twice if this press went/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add again anyway" })).toBeTruthy();
  });

  it("list never loaded, the re-read shows nothing matching: Add again anyway normally", async () => {
    serve(["fail", []]);
    await add(/Couldn't load coverage requirements/);
    expect(await screen.findByText(/so it was probably not saved/)).toBeTruthy();
  });

  it("D6: a failed re-read keeps Add waiting, and Try again reads in place", async () => {
    const seen = serve([[], "fail", []]);
    await add(/No coverage requirements yet/);
    expect(await screen.findByText(/Add waits, because pressing it again would add it twice if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: /^Add$/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/so it was probably not saved/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add again anyway" }) as HTMLButtonElement).disabled).toBe(false));
    expect(seen.posts).toBe(1);
  });

  it("review round 41, D8: pressed while the first read is still on its way, a matching requirement read after is 'unclear', never saved", async () => {
    const seen = { posts: 0, reads: 0 };
    let releaseFirst: () => void = () => {};
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
      seen.reads += 1;
      if (seen.reads === 1) await new Promise<void>((r) => { releaseFirst = r; });
      return { ok: true, status: 200, json: async () => ({ requirements: [MADE], gaps: [] }) };
    }));
    render(<CoveragePage />);
    await screen.findByText(/Loading…/);
    fireEvent.change(screen.getByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    expect(await screen.findByText(/which may be this press or an earlier one/)).toBeTruthy();
    expect((screen.getByLabelText("Minimum people") as HTMLInputElement).value).toBe("2");
    releaseFirst();
    expect(seen.posts).toBe(1);
  });

  it("COV4: the page's Retry over a failed re-read settles the hold once the list reads", async () => {
    const seen = serve([[], "fail", []]);
    await add(/No coverage requirements yet/);
    await screen.findByText(/Add waits/);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/so it was probably not saved/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add again anyway" }) as HTMLButtonElement).disabled).toBe(false));
    expect(seen.posts).toBe(1);
  });

  it("COV4: the page's Retry whose read shows the requirement empties the form", async () => {
    serve([[], "fail", [MADE]]);
    await add(/No coverage requirements yet/);
    await screen.findByText(/Add waits/);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect((screen.getByLabelText("Minimum people") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may have been saved/)).toBeNull();
  });

  it("D6: Try again whose read shows the requirement empties the form", async () => {
    serve([[], "fail", [MADE]]);
    await add(/No coverage requirements yet/);
    await screen.findByText(/Add waits/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((screen.getByLabelText("Minimum people") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may have been saved/)).toBeNull();
  });
});
