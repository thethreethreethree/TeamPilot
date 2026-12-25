// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";

/**
 * Review round 42: the add hold counted people by this name against the roster on screen at the press, which was empty
 * when the first read had failed, so the Ana already on staff was taken as proof the add went in and the form cleared.
 * A roster never read proves nothing. A read right after the press that does find the person says so instead of
 * clearing the form without a word, and a Try again whose read fails again says it still did not load.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
import RosterPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const emp = (id: string, name: string, status = "active") => ({ id, name, role: null, skills: [], maxHoursWeek: null, status });
type Read = "fail" | ReturnType<typeof emp>[] | (() => Promise<Response>);
/** reads: each roster read in order (the last repeats); patch: what a status change answers. */
function serve(reads: Read[], patch: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"))) {
  let n = 0;
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { posts.push(init.body); throw new TypeError("Failed to fetch"); }
    if (init?.method === "PATCH") return patch();
    const r = reads[Math.min(n++, reads.length - 1)]!;
    if (r === "fail") throw new TypeError("Failed to fetch");
    if (typeof r === "function") return r();
    return new Response(JSON.stringify({ employees: r }), { status: 200 });
  }));
  return posts;
}
const ADDED = "The server did not answer, but Ana Lopez was added. It is in the list below.";
const HELD_UNREAD = /Ana Lopez may have been added, and the list could not be read again\. Press Try again to read it/;
const nameBox = () => screen.getByPlaceholderText("Name (required)") as HTMLInputElement;
async function add(name = "Ana Lopez") {
  fireEvent.change(nameBox(), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
}

describe("schedule: what proves a lost add went in (review round 42)", () => {
  it("D2: the first read failed, and Try again shows an Ana: no claim, the form keeps her, and it can be sent again on purpose", async () => {
    const posts = serve(["fail", "fail", [emp("e-old", "Ana Lopez")]]);
    render(<RosterPage />);
    await screen.findByText(/Couldn't load the roster/);
    await add();
    fireEvent.click(within(await screen.findByText(HELD_UNREAD)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/shows someone by this name, but the list from before could not be read, so it may be them or an earlier one: check it; Add staff again anyway adds another\./)).toBeTruthy();
    expect(screen.queryByText(ADDED)).toBeNull();
    expect(nameBox().value).toBe("Ana Lopez");
    expect(posts).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add staff again anyway" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[1]).toBe(posts[0]);
  });

  it("D2: the first read failed, and the read right after the press shows an Ana: no claim, the form keeps her", async () => {
    serve(["fail", [emp("e-old", "Ana Lopez")]]);
    render(<RosterPage />);
    await screen.findByText(/Couldn't load the roster/);
    await add();
    expect(await screen.findByText(/shows someone by this name, but the list from before could not be read/)).toBeTruthy();
    expect(screen.queryByText(ADDED)).toBeNull();
    expect(nameBox().value).toBe("Ana Lopez");
  });

  it("D2: the read right after the press finds a new Ana: the form clears and says she was added", async () => {
    serve([[emp("e1", "Bob Ray")], [emp("e1", "Bob Ray"), emp("e2", "Ana Lopez")]]);
    render(<RosterPage />);
    await screen.findByText("Bob Ray");
    await add();
    expect((await screen.findByText(ADDED)).getAttribute("role")).toBe("status");
    expect(nameBox().value).toBe("");
  });

  it("S2: one Ana on staff before the press, a failed read, and Try again still shows one: not added", async () => {
    serve([[emp("e-old", "Ana Lopez")], "fail", [emp("e-old", "Ana Lopez")]]);
    render(<RosterPage />);
    await screen.findByText("Ana Lopez");
    await add();
    fireEvent.click(within(await screen.findByText(HELD_UNREAD)).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The server did not answer, and the list below, read again, does not show a new Ana Lopez, so they were probably not added. Press Add staff again anyway to add them.")).toBeTruthy();
    expect(screen.queryByText(ADDED)).toBeNull();
    expect(nameBox().value).toBe("Ana Lopez");
  });

  it("S3: a name changed while Try again reads stays, even though the add is found", async () => {
    let release: () => void = () => {};
    serve([
      [emp("e1", "Bob Ray")],
      "fail",
      () => new Promise<Response>((r) => { release = () => r(new Response(JSON.stringify({ employees: [emp("e1", "Bob Ray"), emp("e2", "Ana Lopez")] }), { status: 200 })); }),
    ]);
    render(<RosterPage />);
    await screen.findByText("Bob Ray");
    await add();
    fireEvent.click(within(await screen.findByText(HELD_UNREAD)).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(4));
    fireEvent.change(nameBox(), { target: { value: "Ana Lopez Jr" } });
    await act(async () => { release(); });
    expect(await screen.findByText(ADDED)).toBeTruthy();
    expect(nameBox().value).toBe("Ana Lopez Jr");
  });

  it("D5: the held add's Try again, failing again, says it still did not load", async () => {
    serve([[emp("e1", "Bob Ray")], "fail"]);
    render(<RosterPage />);
    await screen.findByText("Bob Ray");
    await add();
    const line = await screen.findByText(HELD_UNREAD);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(HELD_UNREAD).textContent).toContain("It still did not load."));
  });

  it("D5: the status line's Try again, failing again, says it still did not load", async () => {
    serve([[emp("e1", "Bob Ray")], "fail"]);
    render(<RosterPage />);
    await screen.findByText("Bob Ray");
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    const FAILED = /Bob Ray may have been deactivated, and the list could not be read again\. Press Try again/;
    const line = await screen.findByText(FAILED);
    expect(line.textContent).not.toContain("It still did not load.");
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(FAILED).textContent).toContain("It still did not load."));
  });
});
