// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { CourseManager } from "../CourseManager";
import { TrainingManager } from "../TrainingManager";

/**
 * The course draft and the scenario draft (sweep 2026-12-26): neither is saved, so a lost answer may still be a paid run
 * on its way. It holds the draft button with a role="status" line until the route's time plus the margin has passed
 * since the press (90 s for a course, 60 s for a scenario), then frees it with one role="alert" sentence. A 504 says the
 * run was stopped before it let go of its claim, so it is held until that claim goes stale (review round 47). What the manager typed stays. One press pays for one draft.
 */
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const MATERIAL = "Open the call by confirming time. ".repeat(8);

function serve(url: string, post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const at = String(u);
    if (init?.method === "POST" && at === url) {
      paid.push(JSON.parse(String(init.body ?? "{}")));
      return post();
    }
    if (at.startsWith("/api/coach/remote/course-assignments")) return json({ assignments: [] });
    if (at === "/api/coach/remote/assignable-reps") return json({ members: [] });
    if (at.startsWith("/api/coach/remote/scenarios") || at.startsWith("/api/coach/remote/library")) return json({ scenarios: [], tags: [], stages: [], items: [] });
    if (at.startsWith("/api/coach/remote/assignments")) return json({ assignments: [] });
    if (at.startsWith("/api/coach/remote/courses")) return json({ available: true, courses: [] });
    return json({}, 500);
  }));
  return paid;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("CourseManager: a course draft whose answer was lost", () => {
  const WHAT = "The course draft";
  const open = async () => {
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from my material" }));
    fireEvent.change(screen.getByLabelText("Your material"), { target: { value: MATERIAL } });
  };
  const button = () => screen.getByRole("button", { name: /Draft course|Drafting/ }) as HTMLButtonElement;
  it("no answer: held with a status line for the route's 90 s plus the margin, then freed with an alert; the material stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve("/api/coach/remote/courses/draft", async () => { throw new TypeError("Failed to fetch"); });
    await open();
    fireEvent.click(button());
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT));
    expect(line.getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
    expect((screen.getByLabelText("Your material") as HTMLTextAreaElement).value).toBe(MATERIAL);
    fireEvent.click(button());
    await act(async () => { vi.advanceTimersByTime(100_000); });
    expect(button().disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(button().disabled).toBe(false);
    expect((screen.getByLabelText("Your material") as HTMLTextAreaElement).value).toBe(MATERIAL);
    expect(paid).toHaveLength(1);
  });
  it("a 504 says the run stopped: held until the server lets go of its run, then freed with an alert", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve("/api/coach/remote/courses/draft", async () => json({}, 504));
    await open();
    // Review round 47: the platform stopped the run before it released its claim, so the control stays held until that
    // claim goes stale (90 s + 60 s from the press, plus the margin), past the old minute-and-a-quarter.
    fireEvent.click(button());
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, WHAT), { exact: false })).getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime((90 + 15 + 5) * 1000); });
    expect(button().disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(90) + LOST_MARGIN_MS - (90 + 15 + 5) * 1000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(button().disabled).toBe(false));
  });
  it("the route's busy answer holds it with the busy line", async () => {
    serve("/api/coach/remote/courses/draft", async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await open();
    fireEvent.click(button());
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT))).getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
  });
  it("a refusal with a sentence is said, and the button is free", async () => {
    serve("/api/coach/remote/courses/draft", async () => json({ error: "The AI couldn't draft a course from that material. Try more text, or write it by hand." }, 502));
    await open();
    fireEvent.click(button());
    expect((await screen.findByText(/couldn't draft a course from that material/)).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(button().disabled).toBe(false));
  });
});

describe("TrainingManager: a scenario draft whose answer was lost", () => {
  const WHAT = "The scenario draft";
  const open = async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/training?fromSession=call-1");
    render(<TrainingManager />);
    const title = await screen.findByPlaceholderText("The price-shopper on the phone");
    fireEvent.change(title, { target: { value: "My own title" } });
  };
  const button = () => screen.getByRole("button", { name: "Draft it from the call" }) as HTMLButtonElement;
  it("no answer: held with a status line for the route's 60 s plus the margin, then freed with an alert; the typed title stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve("/api/coach/remote/scenarios/draft", async () => { throw new TypeError("Failed to fetch"); });
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Draft it from the call" }));
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT));
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByText("Couldn't reach the server. Try again.")).toBeNull();
    expect(button().disabled).toBe(true);
    fireEvent.click(button());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(button().disabled).toBe(false);
    expect((screen.getByPlaceholderText("The price-shopper on the phone") as HTMLInputElement).value).toBe("My own title");
    expect(paid).toEqual([{ sessionId: "call-1" }]);
  });
  it("a 504 says the run stopped: held until the server lets go of its run, then freed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve("/api/coach/remote/scenarios/draft", async () => json({}, 504));
    await open();
    // Review round 47: the platform stopped the run before it released its claim, so the control stays held until that
    // claim goes stale (60 s + 60 s from the press, plus the margin), past the old minute-and-a-quarter.
    fireEvent.click(await screen.findByRole("button", { name: "Draft it from the call" }));
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, WHAT), { exact: false })).getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime((60 + 15 + 5) * 1000); });
    expect(button().disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - (60 + 15 + 5) * 1000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(button().disabled).toBe(false));
  });
  it("the route's busy answer holds it with the busy line", async () => {
    serve("/api/coach/remote/scenarios/draft", async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "Draft it from the call" }));
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT))).getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
  });
});
