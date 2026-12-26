// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";
import { BriefTemplatePreview } from "../BriefTemplatePreview";

/**
 * Sweep 2026-12-26: a brief template's preview is a paid AI run that is never saved. A lost answer said "Couldn't preview
 * it — try again." and a second press paid again while the first was still being written. Now a lost answer, or the
 * route's 409 busy answer, holds the button with a role="status" line until the route's minute plus the margin has
 * passed, then frees it with one role="alert" sentence; a refusal with a sentence is said with role="alert".
 */
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const WHAT = "The preview on this call";
const ROWS = [
  { sessionId: "s1", repName: "Rae", callLabel: "Acme discovery", startedAt: "2026-12-10T10:00:00Z" },
  { sessionId: "s2", repName: null, callLabel: null, startedAt: "2026-12-09T10:00:00Z" },
];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
function serve(post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).startsWith("/api/coach/remote/search")) return json({ rows: ROWS });
    paid.push(JSON.parse(String(init?.body ?? "{}")));
    return post();
  }));
  return paid;
}
/** The template editor's typed question, as BriefTemplatesManager holds it, above the preview. */
function Editor() {
  const [q, setQ] = useState("What budget did they mention?");
  return (
    <>
      <textarea aria-label="Question" value={q} onChange={(e) => setQ(e.currentTarget.value)} />
      <BriefTemplatePreview sections={[{ question: q, instructions: "" }]} />
    </>
  );
}
const button = () => screen.findByRole("button", { name: /Try it on this call|Trying/ }) as Promise<HTMLButtonElement>;

describe("BriefTemplatePreview: a preview whose answer was lost", () => {
  it("no answer holds the button with a status line until the route's minute plus the margin, then frees it with one alert; typed text and the picked call stay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<Editor />);
    fireEvent.change(await screen.findByLabelText("Call to try it on"), { target: { value: "s2" } });
    fireEvent.click(await button());
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(async () => expect((await button()).disabled).toBe(true));
    fireEvent.click(await button());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect((await button()).disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect((await button()).disabled).toBe(false);
    expect(paid).toHaveLength(1);
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe("What budget did they mention?");
    expect((screen.getByLabelText("Call to try it on") as HTMLSelectElement).value).toBe("s2");
    expect(screen.queryByText("Couldn't preview it — try again.")).toBeNull();
  });
  it("a gateway's error with no sentence holds it the same way", async () => {
    serve(async () => json({}, 502));
    render(<Editor />);
    fireEvent.click(await button());
    expect(await screen.findByText(heldRunLine({ busy: false }, WHAT))).toBeTruthy();
    expect((await button()).disabled).toBe(true);
  });
  // Review round 47: the platform stopped the run before it released its claim, so the button stays held until that
  // claim goes stale (60 s + 60 s from the press, plus the margin), past the old minute-and-a-quarter.
  it("a 504 says the run stopped: held until the server lets go of its run, then freed with the alert", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve(async () => json({}, 504));
    render(<Editor />);
    fireEvent.click(await button());
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, WHAT), { exact: false })).getAttribute("role")).toBe("status");
    expect((await button()).disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(80_000); });
    expect((await button()).disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - 80_000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    await waitFor(async () => expect((await button()).disabled).toBe(false));
  });
  it("the route's busy answer holds it with the busy line, and pays for nothing more", async () => {
    const paid = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    render(<Editor />);
    fireEvent.click(await button());
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT))).getAttribute("role")).toBe("status");
    expect((await button()).disabled).toBe(true);
    fireEvent.click(await button());
    expect(paid).toHaveLength(1);
  });
  it("a refusal with a sentence is said as an alert, and the button is free", async () => {
    serve(async () => json({ error: "This call has no transcript to try it on yet." }, 409));
    render(<Editor />);
    fireEvent.click(await button());
    expect((await screen.findByText("This call has no transcript to try it on yet.")).getAttribute("role")).toBe("alert");
    await waitFor(async () => expect((await button()).disabled).toBe(false));
    expect(screen.queryByText(heldRunLine({ busy: false }, WHAT))).toBeNull();
  });
  it("editing the questions is another run: the button is free for it", async () => {
    serve(async () => json({}, 502));
    render(<Editor />);
    fireEvent.click(await button());
    await screen.findByText(heldRunLine({ busy: false }, WHAT));
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "Who decides?" } });
    await waitFor(async () => expect((await button()).disabled).toBe(false));
  });
});
