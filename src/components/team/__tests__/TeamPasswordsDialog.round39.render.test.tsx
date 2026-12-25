// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { TeamPasswordsDialog } from "../TeamPasswordsDialog";

/**
 * Cross-exam round 39 on creating a team password with no answer.
 *  · Survivor 12: the list never loaded before the press and the re-read shows a matching one: that is "may be this
 *    press or an earlier one", never "probably not created".
 *  · D6: a failed re-read offered Create again anyway; now Create waits and Try again reads in place.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const SECRET = "Zz9!synthetic-pass-long";
// No readable creation time, so the list alone cannot say whether it is this press (sweep 2026-12-25: a readable time decides it).
const MADE = { id: "p2", title: "Night team", secret: SECRET, created_at: "" };

/** List reads in order ("fail" or the rows; the last repeats). Every POST gets no answer. */
function serve(lists: Array<"fail" | unknown[]>) {
  const st = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { st.posts += 1; throw new TypeError("Failed to fetch"); }
    const l = lists[Math.min(st.reads++, lists.length - 1)]!;
    if (l === "fail") return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ passwords: l }));
  }));
  return st;
}
async function create(firstLoaded: RegExp) {
  render(<TeamPasswordsDialog open onClose={() => {}} />);
  await screen.findByText(firstLoaded);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Night team" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: SECRET } });
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
}

describe("TeamPasswordsDialog, cross-exam round 39", () => {
  it("survivor 12: list never loaded, the re-read shows a matching one: says it may be this press, not 'probably not created'", async () => {
    serve(["fail", [MADE]]);
    await create(/couldn.t be loaded|could not be loaded|Couldn.t load/i);
    expect((await screen.findByText(/shows below, which may be this press or an earlier one/)).getAttribute("role")).toBe("status");
    expect(screen.queryByText(/probably not created/)).toBeNull();
    expect(screen.getByText(/it makes a second one if this press went/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create again anyway" })).toBeTruthy();
  });

  // Sweep 2026-12-25: the creation time decides what the list alone could not.
  it("list never loaded, the matching one was created before the press: an earlier one, Create again anyway", async () => {
    serve(["fail", [{ ...MADE, created_at: "2026-11-01T00:00:00Z" }]]);
    await create(/couldn.t be loaded|could not be loaded|Couldn.t load/i);
    expect((await screen.findByText(/but it was created before this press, so it is an earlier one and this press probably did not create it/)).getAttribute("role")).toBe("status");
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Night team");
    expect(screen.getByRole("button", { name: "Create again anyway" })).toBeTruthy();
  });
  it("list never loaded, the matching one was created since the press: it was created, and the boxes empty", async () => {
    serve(["fail", [{ ...MADE, created_at: new Date().toISOString() }]]);
    await create(/couldn.t be loaded|could not be loaded|Couldn.t load/i);
    await waitFor(() => expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(""));
    expect(screen.queryByText(/may be this press or an earlier one/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Create again anyway" })).toBeNull();
  });

  it("list never loaded, the re-read shows nothing matching: Create again anyway normally", async () => {
    serve(["fail", []]);
    await create(/couldn.t be loaded|could not be loaded|Couldn.t load/i);
    expect(await screen.findByText(/so it was probably not created/)).toBeTruthy();
  });

  it("D6: a failed re-read keeps Create waiting, and Try again reads in place", async () => {
    const st = serve([[], "fail", []]);
    await create(/No team passwords yet/);
    expect(await screen.findByText(/Create waits, because pressing it again would make a second one if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create again anyway" })).toBeNull();
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).disabled).toBe(true);
    const tries = screen.getAllByRole("button", { name: "Try again" });
    fireEvent.click(tries[tries.length - 1]!);
    expect(await screen.findByText(/so it was probably not created/)).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement).disabled).toBe(false));
    expect(st.posts).toBe(1);
  });
});
