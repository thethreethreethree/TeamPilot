// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Support requests on screen (C-COM-14, 2026-12-26): the feedback form's opt-in, the reply box's lost-answer read-back,
 * and My feedback's EloState support section.
 */
const toasts = vi.hoisted(() => ({ success: [] as string[][], error: [] as string[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: string[]) => toasts.success.push(a), error: (...a: string[]) => toasts.error.push(a), info: vi.fn(), warn: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/data/team", () => ({ fetchTeam: async () => ({ members: [] }) }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => ({ enabled: false }) }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/lib/coach/observe", () => ({ observePatterns: vi.fn() }));
vi.mock("../FeedbackScreenshotEditor", () => ({ FeedbackScreenshotEditor: () => null }));
import { FeedbackPanel } from "../FeedbackPanel";
import { SupportReplyBox, threadShows } from "../SupportThread";
import { threadsByFeedback, latestStatus } from "@/lib/support/supportRequests";
import MyFeedbackPage from "@/app/dashboard/feedback/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.success.length = 0;
  toasts.error.length = 0;
});
const FID = "bd19836d-db62-411c-85ab-251ccaca5645";

describe("the thread, as data", () => {
  it("builds one thread per sent report; the latest status is the last one set", () => {
    const m = threadsByFeedback([{ id: "r1", feedback_id: "f1", sent_at: "s" }], [
      { request_id: "r1", status: "received", note: "", by_support: true, at: "a" },
      { request_id: "r1", status: null, note: "More detail", by_support: false, at: "b" },
      { request_id: "r1", status: "bogus", note: "x", by_support: true, at: "c" },
    ]);
    expect(m.get("f1")?.status).toBe("received");
    expect(m.get("f1")?.events.map((e) => e.status)).toEqual(["received", null, null]);
    expect(latestStatus([])).toBeNull();
  });
  it("threadShows matches the press's side, words and status only", () => {
    const at = new Date(Date.now() + 1000).toISOString();
    const ev = [{ status: null, note: "Hi", bySupport: false, at }];
    expect(threadShows(ev, { note: "Hi", status: null, pressedAt: Date.now() }, false)).toBe(true);
    expect(threadShows(ev, { note: "Hi", status: null, pressedAt: Date.now() }, true)).toBe(false);
    expect(threadShows(ev, { note: "Hello", status: null, pressedAt: Date.now() }, false)).toBe(false);
    // The same words written well before this press are an earlier note, not this one (cross-exam round 50).
    const old = [{ status: null, note: "Hi", bySupport: false, at: new Date(Date.now() - 10 * 60_000).toISOString() }];
    expect(threadShows(old, { note: "Hi", status: null, pressedAt: Date.now() }, false)).toBe(false);
  });
});

describe("feedback form: Also send to EloState support", () => {
  const fill = () => {
    fireEvent.input(screen.getByLabelText("One sentence — what happened or what you noticed"), { target: { value: "Export is blank" } });
  };
  it("unticked by default: the report is filed without to_support", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ id: FID, status: "open" })));
    vi.stubGlobal("fetch", f);
    render(<FeedbackPanel onClose={vi.fn()} />);
    expect((screen.getByRole("checkbox", { name: /Also send to EloState support/ }) as HTMLInputElement).checked).toBe(false);
    fill();
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/ }));
    await waitFor(() => expect(toasts.success.length).toBe(1));
    const post = f.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).not.toHaveProperty("to_support");
  });
  it("ticked: sends to_support; a send that did not land says so and where to send it from", async () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify({ id: FID, status: "open", supportSent: false })));
    vi.stubGlobal("fetch", f);
    render(<FeedbackPanel onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Also send to EloState support/ }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/ }));
    await waitFor(() => expect(toasts.error.length).toBe(1));
    expect(toasts.error[0]).toEqual(["Saved, but not sent to EloState support", "Open it in My feedback and press Send to EloState support."]);
    expect(JSON.parse(String(f.mock.calls.find((c) => c[1]?.method === "POST")![1]!.body)).to_support).toBe(true);
  });
});

describe("feedback form: a lost answer with the box ticked (cross-exam round 50)", () => {
  it("the read-back finds the report: the toast says to check in My feedback whether it reached support", async () => {
    let posted = false;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, i?: RequestInit) => {
      if (i?.method === "POST") {
        posted = true;
        throw new TypeError("Failed to fetch");
      }
      return new Response(JSON.stringify({ feedback: posted ? [{ id: FID, kind: "bug", title: "Export is blank", body: "", created_at: new Date(Date.now() + 1000).toISOString() }] : [] }));
    }));
    render(<FeedbackPanel onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Also send to EloState support/ }));
    fireEvent.input(screen.getByLabelText("One sentence — what happened or what you noticed"), { target: { value: "Export is blank" } });
    fireEvent.click(screen.getByRole("button", { name: /^Submit$/ }));
    await waitFor(() => expect(toasts.success.length).toBe(1));
    expect(toasts.success[0]).toEqual(["Feedback received", "The server did not answer, but it is on the record in My feedback. Check there whether it reached EloState support; sending it again from there is safe."]);
  });
});

describe("the reply box after a lost answer", () => {
  const box = (readBack: () => Promise<unknown>, done: () => Promise<boolean> = async () => true) => {
    const onDone = vi.fn(done);
    render(<SupportReplyBox url="/r" bySupport={false} readBack={readBack as never} onDone={onDone} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Reply to EloState support" }), { target: { value: "Happens on Safari" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    return onDone;
  };
  it("a read that shows the reply clears the box and is done, with no second send", async () => {
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    const onDone = box(async () => [{ status: null, note: "Happens on Safari", bySupport: false, at: new Date(Date.now() + 500).toISOString() }]);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect((screen.getByRole("textbox", { name: "Reply to EloState support" }) as HTMLTextAreaElement).value).toBe("");
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("a read that shows nothing before the route could have finished holds Send; after that it says not saved (cross-exam round 50)", async () => {
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    const readBack = vi.fn(async () => []);
    const t0 = Date.now();
    box(readBack);
    expect((await screen.findByRole("status")).textContent).toMatch(/^The server did not answer, and the request read again does not show this yet\. It may still be saving/);
    expect((screen.getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    // Still inside the window: Check again keeps it held and says so.
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/It still does not show\./));
    // Past the route's 15 s plus the 15 s margin: the read that shows nothing now means it was not saved.
    const now = vi.spyOn(Date, "now").mockReturnValue(t0 + 31_000);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(/after it had time to finish does not show this, so it was not saved/);
      expect((screen.getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(false);
    } finally {
      now.mockRestore();
    }
    expect(f).toHaveBeenCalledTimes(1);
    expect(readBack).toHaveBeenCalledTimes(3);
  });
  it("a reply that landed but whose thread could not be read again says so, with a Try again that only reads (cross-exam round 50)", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ saved: true })));
    vi.stubGlobal("fetch", f);
    const onDone = box(async () => [], async () => false);
    expect((await screen.findByRole("status")).textContent).toMatch(/^Sent\. The thread could not be read again, so it is not shown here yet\./);
    expect((screen.getByRole("textbox", { name: "Reply to EloState support" }) as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/It still did not load\./));
    expect(f).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(2);
  });
  it("a failed read holds Send behind Check again, which only reads and says a second failure", async () => {
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    const readBack = vi.fn(async () => null);
    box(readBack);
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been saved.*Check again/);
    expect((screen.getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/It still did not load\./));
    expect(f).toHaveBeenCalledTimes(1);
    expect(readBack).toHaveBeenCalledTimes(2);
  });
});

describe("My feedback: EloState support", () => {
  const row = (support: unknown) => ({ id: FID, kind: "bug", title: "Export is blank", body: "", page_path: "/x", payload: {}, status: "open", triaged_at: null, resolved_at: null, resolution_note: null, duplicate_of: null, created_at: "2026-12-26T01:00:00Z", support });
  it("an unsent report offers Send to EloState support, which sends and then shows the thread", async () => {
    let sent = false;
    const f = vi.fn(async (u: string, i?: RequestInit) => {
      if (i?.method === "POST") {
        sent = true;
        return new Response(JSON.stringify({ sent: true }));
      }
      return new Response(JSON.stringify({ feedback: [row(sent ? { requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: null, events: [] } : null)] }));
    });
    vi.stubGlobal("fetch", f);
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    fireEvent.click(screen.getByRole("button", { name: "Send to EloState support" }));
    expect(await screen.findByText(/Sent to EloState support ·/)).toBeTruthy();
    expect(f.mock.calls.find((c) => c[1]?.method === "POST")![0]).toBe(`/api/feedback/${FID}/support`);
    expect(screen.getByText("EloState: Sent")).toBeTruthy();
  });
  it("opening a thread marks support's latest answer seen; a closed report or one with only the sender's notes does not (C-COM-14 notifications)", async () => {
    window.localStorage.clear();
    const events = [
      { status: "need_more_info", note: "Which browser?", bySupport: true, at: "2026-12-26T03:00:00Z" },
      { status: null, note: "Safari", bySupport: false, at: "2026-12-26T04:00:00Z" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [row({ requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: "need_more_info", events }), { ...row({ requestId: "r2", sentAt: "s", status: null, events: [events[1]] }), id: "f-other", title: "Other" }] }))));
    render(<MyFeedbackPage />);
    await screen.findByText("Export is blank");
    // The row with an answer not opened here says so; the one with only the sender's own note does not (review round 51).
    expect(await screen.findAllByText("New answer")).toHaveLength(1);
    expect(screen.getByText("Export is blank").closest("button")!.textContent).toContain("New answer");
    expect(window.localStorage.getItem("elostate.supportSeen.v1")).toBeNull();
    fireEvent.click(screen.getByText("Other"));
    expect(window.localStorage.getItem("elostate.supportSeen.v1")).toBeNull();
    fireEvent.click(screen.getByText("Export is blank"));
    expect(JSON.parse(window.localStorage.getItem("elostate.supportSeen.v1")!)).toEqual({ [FID]: "2026-12-26T03:00:00Z" });
    await waitFor(() => expect(screen.queryByText("New answer")).toBeNull());
  });
  it("a sent report shows support's status and notes; a failed support read says so instead of offering a send", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [row({ requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: "looking_into_it", events: [{ status: "looking_into_it", note: "Reproduced it.", bySupport: true, at: "2026-12-26T03:00:00Z" }] })] }))));
    render(<MyFeedbackPage />);
    expect(await screen.findByText("EloState: Looking into it")).toBeTruthy();
    fireEvent.click(screen.getByText("Export is blank"));
    expect(screen.getByText("Reproduced it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to EloState support" })).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [row(undefined)], supportFailed: true }))));
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    expect(screen.getByText(/Couldn.t read whether this was sent to EloState support/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to EloState support" })).toBeNull();
  });
  it("a support read that fails again on Try again says so", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ feedback: [row(undefined)], supportFailed: true })));
    vi.stubGlobal("fetch", f);
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    const n = f.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(/It still did not load\./)).toBeTruthy());
    expect(f.mock.calls.length).toBe(n + 1);
  });
  it("a send that landed while the list could not be read offers a Try again that only reads, then shows the thread", async () => {
    let reads = 0;
    const f = vi.fn(async (_u: string, i?: RequestInit) => {
      if (i?.method === "POST") return new Response(JSON.stringify({ sent: true }));
      reads += 1;
      if (reads === 2) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ feedback: [row(reads > 2 ? { requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: null, events: [] } : null)] }));
    });
    vi.stubGlobal("fetch", f);
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    fireEvent.click(screen.getByRole("button", { name: "Send to EloState support" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/Sent to EloState support\. The list could not be read again, so the thread is not shown yet\./);
    // The unsent text and the Send button would contradict "Sent" (cross-exam round 50).
    expect(screen.queryByText(/Only your company sees this report/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Send to EloState support" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Sent to EloState support ·/)).toBeTruthy();
    expect(f.mock.calls.filter((c) => c[1]?.method === "POST").length).toBe(1);
    expect(screen.queryByText(/The list could not be read again/)).toBeNull();
  });
  it("a reply that landed while the list could not be read says so beside the empty box (cross-exam round 50)", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, i?: RequestInit) => {
      if (i?.method === "POST") return new Response(JSON.stringify({ replied: true }));
      reads += 1;
      return reads === 1 ? new Response(JSON.stringify({ feedback: [row({ requestId: "r1", sentAt: "2026-12-26T02:00:00Z", status: null, events: [] })] })) : new Response("{}", { status: 500 });
    }));
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    fireEvent.change(screen.getByLabelText("Reply to EloState support"), { target: { value: "It happens on Safari" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Sent\. The thread could not be read again, so it is not shown here yet\./);
    expect((screen.getByLabelText("Reply to EloState support") as HTMLTextAreaElement).value).toBe("");
  });
  it("a screenshot that is not an inline image is not loaded in My feedback (cross-exam round 50)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ feedback: [{ ...row(null), payload: { screenshot_data_url: "https://attacker.example/pixel.png" } }, { ...row(null), id: "f2", title: "Login loops", payload: { screenshot_data_url: "data:image/png;base64,AAAA" } }] }))));
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    await screen.findByRole("region", { name: "EloState support" });
    expect(screen.queryByRole("img", { name: "Screenshot" })).toBeNull();
    fireEvent.click(screen.getByText("Login loops"));
    await waitFor(() => expect(screen.getByRole("img", { name: "Screenshot" }).getAttribute("src")).toBe("data:image/png;base64,AAAA"));
  });
  it("that Try again failing again says so", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, i?: RequestInit) => {
      if (i?.method === "POST") return new Response(JSON.stringify({ sent: true }));
      reads += 1;
      return reads === 1 ? new Response(JSON.stringify({ feedback: [row(null)] })) : new Response("{}", { status: 500 });
    }));
    render(<MyFeedbackPage />);
    fireEvent.click(await screen.findByText("Export is blank"));
    fireEvent.click(screen.getByRole("button", { name: "Send to EloState support" }));
    await screen.findByText(/The list could not be read again/);
    expect(screen.getByRole("status").textContent).not.toMatch(/still/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/It still did not load\./));
  });
});
