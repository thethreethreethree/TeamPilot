// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { BRIEF_FREED, ContactBrief, ReportCites, briefHeldLine } from "../DealBrief";

/** The contact brief (C-AI-02): nothing is fetched until asked; it says it isn't saved; errors are said, not hidden. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});
const cite = { sessionId: "s2", seq: 1, atMs: 1000 };

describe("ContactBrief", () => {
  it("writes on click, shows cited points, and says it isn't saved", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ brief: { standing: "Signs off on budget.", happened: [{ text: "Owns the budget.", cites: [cite] }], risks: [], next: [{ text: "Send her the ROI sheet", cites: [cite] }] }, writtenAt: "2026-12-12T10:00:00Z" })));
    vi.stubGlobal("fetch", f);
    render(<ContactBrief contactId="c1" name="Dana" />);
    expect(f).not.toHaveBeenCalled();
    expect(screen.getByText(/It isn.t saved/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("Owns the budget.")).toBeTruthy();
    expect(screen.getByText("Send her the ROI sheet")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "[0:01]" })[0]!.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s2?t=1");
    expect(screen.getByText(/not saved — it.s gone when you leave this page/)).toBeTruthy();
    expect(f).toHaveBeenCalledWith("/api/coach/remote/contacts/c1/brief", { method: "POST" });
  });
  it("Gong builder 5: reads the record as its own source; a record cite shows its words; a record not open is said", async () => {
    const body = (recordIncluded: boolean) => ({ brief: { standing: "", happened: [{ text: "Owns the budget.", cites: [cite] }], risks: [{ text: "Taken off Gutters.", cites: [{ record: 3, text: "2026-12-04: taken off Gutters" }] }], next: [] }, writtenAt: "2026-12-12T10:00:00Z", calls: 2, recordIncluded });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body(true)))));
    render(<ContactBrief contactId="c1" name="Dana" />);
    expect(screen.getByText(/reads the calls Dana was on and Dana.s record/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("[record: 2026-12-04: taken off Gutters]")).toBeTruthy();
    expect(screen.getByText("Read from 2 calls and Dana's record.")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body(false)))));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    expect(await screen.findByText("Read from 2 calls only: Dana's record isn't open to you, so it was left out.")).toBeTruthy();
  });
  it("a lost answer holds Write a brief with a status line saying when it comes back, offers no Check again, and frees it with one alert (review round 46)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-12-26T15:00:10Z"));
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const line = screen.getByText(/^The brief has not come back and is not saved, so Write a brief stays off in case it is still being written, and comes back by /);
    expect(line.getAttribute("role")).toBe("status");
    // 90 s + 15 s from the press, rounded up to the minute: 15:02.
    const at = new Date(Math.ceil(new Date("2026-12-26T15:01:55.250Z").getTime() / 60_000) * 60_000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(line.textContent).toContain(`comes back by ${at}.`);
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(104_000); });
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(BRIEF_FREED)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    const freed = screen.getByText(BRIEF_FREED);
    expect(freed.getAttribute("role")).toBe("alert");
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
  // Review round 47: the 504 left the server's claim until its stale window ((90 + 60) s from the press); freed at once,
  // the next press got "already being written", which was false.
  it("a gateway timeout says the run stopped and holds Write a brief until the server lets go of that run", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const f = vi.fn(async () => new Response("<html>gateway timeout</html>", { status: 504 }));
    vi.stubGlobal("fetch", f);
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const line = screen.getByText(/^The brief stopped before it finished and is not saved, so Write a brief stays off until the server has let go of that run/);
    expect(line.getAttribute("role")).toBe("status");
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(110_000); });
    expect(screen.queryByText(BRIEF_FREED)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(56_000); });
    expect(screen.getByText(BRIEF_FREED).getAttribute("role")).toBe("alert");
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });
  // Review round 49: the hold is kept in this tab per contact, so a reload inside it neither pays nor calls the stopped
  // run "already being written", and another contact's brief is not held by it.
  it("a stopped brief is still held after a reload, for that contact only", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const f = vi.fn(async (url: string) =>
      url.includes("/c1/") ? new Response("", { status: 504 }) : new Response(JSON.stringify({ brief: { standing: "", happened: [{ text: "Owns the budget.", cites: [cite] }], risks: [], next: [] }, writtenAt: "2026-12-12T10:00:00Z" })));
    vi.stubGlobal("fetch", f);
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText(/^The brief stopped before it finished/)).toBeTruthy();
    cleanup();
    render(<ContactBrief contactId="c1" name="Dana" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText(/^The brief stopped before it finished/).getAttribute("role")).toBe("status");
    const write = screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement;
    expect(write.disabled).toBe(true);
    write.disabled = false;
    fireEvent.click(write);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(f).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/already being written/)).toBeNull();
    cleanup();
    render(<ContactBrief contactId="c2" name="Eli" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.queryByText(/stopped before it finished/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText("Owns the budget.")).toBeTruthy();
    expect(f).toHaveBeenLastCalledWith("/api/coach/remote/contacts/c2/brief", { method: "POST" });
  });
  it("a second press's 409 building holds the button with the busy line and no Check again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 })));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    const line = await screen.findByText(/^A brief is already being written and is not saved, so Write a brief stays off until that run has had time to finish, and comes back /);
    expect(line.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect((screen.getByRole("button", { name: /Write a brief/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  // Review round 47: a 504 left the server's claim in place until its stale window; the line says the run stopped.
  it("the held line after a gateway timeout says the run stopped and the server lets go of it", () => {
    expect(briefHeldLine({ busy: false, stopped: true, endsAt: 1_060_000 }, "Write a brief", 1_000_000)).toBe(
      "The brief stopped before it finished and is not saved, so Write a brief stays off until the server has let go of that run, and comes back in about a minute.",
    );
  });
  it("the held line says \"in about a minute\" when a minute or less is left", () => {
    expect(briefHeldLine({ busy: false, endsAt: 1_060_000 }, "Write a brief", 1_000_000)).toBe(
      "The brief has not come back and is not saved, so Write a brief stays off in case it is still being written, and comes back in about a minute.",
    );
  });
  it("record lines render their words, never \"[line undefined]\", and link to no /calls/undefined (review round 46)", () => {
    render(<ReportCites cites={[{ record: 2, text: "2026-12-04: taken off Gutters" }, { sessionId: "s9", seq: 7, atMs: null }]} />);
    expect(screen.getByText("[record: 2026-12-04: taken off Gutters]")).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s9");
    expect(links[0]!.textContent).toBe("[line 7]");
  });
  it("a refused write says why", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Link this contact to a call first — the brief is read from their calls." }), { status: 409 })));
    render(<ContactBrief contactId="c1" name="Dana" />);
    fireEvent.click(screen.getByRole("button", { name: /Write a brief/ }));
    const msg = await screen.findByText(/Link this contact to a call first/);
    expect(msg.getAttribute("role")).toBe("alert");
  });
});
