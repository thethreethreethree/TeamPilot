// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";

/**
 * The research report panel (C-AI-31 / C-AI-11), every state: loading; a failed read behind Try again, which only
 * reads; no calls (nothing to write from); a report written and shown with its call and record cites; a second press
 * while it runs sends nothing; a refusal said with role="alert"; no answer, then the read back shows the report, shows
 * nothing ("Write it again anyway", only then), shows it being written (held behind a read), or fails (held, no "again
 * anyway"); being written on load; stale offers a fresh one; copy and print.
 */
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
import { ResearchReport, reportText } from "../ResearchReport";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete document.documentElement.dataset.printOnly; });

const REPORT = {
  summary: [{ text: "Late-stage and slipping.", cites: [{ record: 2, text: "2026-12-02: close date changed from 2027-01-15 to 2027-03-01" }] }],
  buyer: [{ text: "They need it by March.", cites: [{ sessionId: "s1", seq: 4, atMs: 61_000 }] }],
  risks: [],
  questions: [{ text: "Who signs?", cites: [{ sessionId: "s2", seq: 9, atMs: null }] }],
  next: [{ text: "Book the next call.", cites: [{ record: 1, text: "Now: next call not booked." }] }],
  read: { calls: 2, recordLines: 3 },
};
type Get = { available?: boolean; report?: unknown; createdAt?: string | null; stale?: boolean; writing?: boolean | null; calls?: number; linked?: number };
type Post = "ok" | "drop" | "refused" | "writing";

function mount(o: { get?: Get; getFails?: number; post?: Post; afterPost?: Get; afterPostFails?: boolean; hold?: boolean } = {}) {
  const st = { gets: 0, posts: 0, afterPost: false, release: null as null | (() => void), getFails: o.getFails ?? 0 };
  const base: Get = { available: true, report: null, createdAt: null, stale: false, writing: false, calls: 2, linked: 2, ...o.get };
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => {
    if (init?.method === "POST") {
      st.posts += 1;
      if (o.hold) await new Promise<void>((r) => { st.release = r; });
      st.afterPost = true;
      if (o.post === "drop") throw new TypeError("Failed to fetch");
      if (o.post === "refused") return new Response(JSON.stringify({ error: "The coach isn't answering on this account right now." }), { status: 409 });
      if (o.post === "writing") return new Response(JSON.stringify({ error: "This report is already being written. It will show here when it's done.", writing: true }), { status: 409 });
      return new Response(JSON.stringify({ report: REPORT, createdAt: "2026-12-25T10:00:00Z", stale: false, stored: false }));
    }
    st.gets += 1;
    if (st.getFails > 0 || (st.afterPost && o.afterPostFails)) {
      if (st.getFails > 0) st.getFails -= 1;
      else o.afterPostFails = false;
      return new Response(JSON.stringify({ error: "Couldn't read this deal's research report." }), { status: 500 });
    }
    return new Response(JSON.stringify(st.afterPost && o.afterPost ? { ...base, ...o.afterPost } : base));
  }));
  render(<ResearchReport subject="deal" id="d1" />);
  return st;
}
const writeBtn = () => screen.getByRole("button", { name: /Write a research report|Write a fresh report|Writing the report/ }) as HTMLButtonElement;

describe("research report panel", () => {
  it("says it is loading, then offers to write one", async () => {
    mount();
    expect(screen.getByText(/Loading the research report/)).toBeTruthy();
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
  });

  it("a failed read is held behind Try again, which only reads", async () => {
    const st = mount({ getFails: 1 });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't load this deal's research report/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    expect(st.posts).toBe(0);
    expect(st.gets).toBe(2);
  });

  it("with no calls there is nothing to write from, and it says why", async () => {
    mount({ get: { calls: 0, linked: 0 } });
    await screen.findByText("Link calls to this deal first. The report reads its calls and its record.");
    expect(writeBtn().disabled).toBe(true);
  });

  it("writes once, then shows each section with its call and record cites", async () => {
    const st = mount({ post: "ok" });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("status")).textContent).toBe("Report written and saved.");
    expect(st.posts).toBe(1);
    expect(screen.getByText("They need it by March.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "call 1 · 1:01" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?t=61");
    expect(screen.getByRole("link", { name: "call 2 · line 9" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s2");
    expect(screen.getByText("record: Now: next call not booked.")).toBeTruthy();
    expect(screen.getByText("Nothing the calls or the record show.")).toBeTruthy(); // risks
    // A fresh report is saved: writing it again for the same calls and record is not offered.
    expect(screen.queryByRole("button", { name: /Write a/ })).toBeNull();
  });

  it("a second press while it runs sends nothing", async () => {
    const st = mount({ post: "ok", hold: true });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect(writeBtn().disabled).toBe(true);
    expect(writeBtn().textContent).toMatch(/Writing the report/);
    fireEvent.click(writeBtn());
    expect(st.posts).toBe(1);
    await act(async () => { st.release?.(); });
    await screen.findByText("They need it by March.");
    expect(st.posts).toBe(1);
  });

  it("a refusal is one plain sentence with role=alert", async () => {
    mount({ post: "refused" });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("alert")).textContent).toBe("The coach isn't answering on this account right now.");
    expect(writeBtn().disabled).toBe(false);
  });

  it("no answer, and the read back shows the new report: shown, nothing run twice", async () => {
    const st = mount({ post: "drop", afterPost: { report: REPORT, createdAt: "2026-12-25T10:00:00Z" } });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("status")).textContent).toMatch(/slow to answer, but the report was written and saved/);
    expect(screen.getByText("They need it by March.")).toBeTruthy();
    expect(st.posts).toBe(1);
  });

  it("no answer, and a read that worked shows nothing: only then 'Write it again anyway'", async () => {
    const st = mount({ post: "drop" });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/a fresh read shows no new report, so it was not saved/);
    expect(writeBtn().disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Write it again anyway" })); });
    expect(st.posts).toBe(2);
  });

  it("no answer, and the read shows it being written: held behind a read-only Check again, no 'again anyway'", async () => {
    const st = mount({ post: "drop", afterPost: { writing: true } });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    const line = await screen.findByText(/The server did not answer, and the report is still being written/);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Write it again anyway" })).toBeNull();
    expect(writeBtn().disabled).toBe(true);
    const gets = st.gets;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
    expect(st.gets).toBe(gets + 1);
    expect(st.posts).toBe(1);
    // Review round 44: a check that read and still shows it being written says so, never "It still did not load."
    await screen.findByText(/Nothing new yet\./);
    expect(screen.queryByText(/It still did not load/)).toBeNull();
  });

  // Review round 44, survivor R29: a read that cannot tell whether a run is going holds, never "again anyway".
  it("no answer, and the read cannot tell whether it is being written: held behind Try again, which only reads", async () => {
    const st = mount({ post: "drop", afterPost: { writing: null } });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have been written, and it could not be read again/);
    expect(screen.queryByRole("button", { name: /Write it again/ })).toBeNull();
    expect(writeBtn().disabled).toBe(true);
    const gets = st.gets;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    expect(st.gets).toBe(gets + 1);
    expect(screen.queryByRole("button", { name: /Write it again/ })).toBeNull();
    expect(writeBtn().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });

  it("a page whose read cannot tell whether a report is being written holds the button behind Try again", async () => {
    const st = mount({ get: { writing: null } });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't check whether a report on this deal is being written now/);
    expect(writeBtn().disabled).toBe(true);
    fireEvent.click(writeBtn());
    expect(st.posts).toBe(0);
  });

  it("no answer, and the read fails: held, Try again only reads, and 'again anyway' comes only after a read that works", async () => {
    const st = mount({ post: "drop", afterPostFails: true });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/may have been written, and it could not be read again/);
    expect(screen.queryByRole("button", { name: "Write it again anyway" })).toBeNull();
    expect(writeBtn().disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    await screen.findByRole("button", { name: "Write it again anyway" });
    expect(st.posts).toBe(1);
  });

  it("a press answered 'being written' (another tab) is held behind a read", async () => {
    const st = mount({ post: "writing" });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    expect((await screen.findByRole("status")).textContent).toMatch(/This report is already being written by another run/);
    expect(writeBtn().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });

  // Review round 44: the other run's outcome is said as the other run's, never as "the server did not answer".
  it("another run's report: when it ends with nothing, the line says so and offers Write it again", async () => {
    const st = mount({ post: "writing", afterPost: { writing: false } });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    await screen.findByText(/already being written by another run/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
    expect((await screen.findByRole("alert")).textContent).toBe("The other run ended without a report. Write it again");
    expect(screen.queryByText(/The server did not answer/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Write it again anyway" })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Write it again" })); });
    expect(st.posts).toBe(2);
  });

  it("another run's report: when it is written, it is shown as the other run's", async () => {
    mount({ post: "writing", afterPost: { report: REPORT, createdAt: "2026-12-25T10:00:00Z" } });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    await screen.findByText(/already being written by another run/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
    expect((await screen.findByRole("status")).textContent).toBe("The other run finished, and this is the report it wrote.");
    expect(screen.queryByText(/slow to answer/)).toBeNull();
    expect(screen.getByText("They need it by March.")).toBeTruthy();
  });

  it("another run's report: a check that fails says the other run could not be checked, held behind Try again", async () => {
    const st = mount({ post: "writing", afterPostFails: true });
    await waitFor(() => expect(writeBtn().disabled).toBe(false));
    await act(async () => { fireEvent.click(writeBtn()); });
    await screen.findByText(/already being written by another run/);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Another run was writing this report, and it could not be read again to check whether it finished\. Writing waits until it reads\./);
    expect(screen.queryByText(/The server did not answer/)).toBeNull();
    expect(writeBtn().disabled).toBe(true);
    expect(st.posts).toBe(1);
  });

  it("a report being written when the page opens holds the button and says so, with a Check again that only reads", async () => {
    const st = mount({ get: { writing: true } });
    const line = await screen.findByText(/A report on this deal is being written now/);
    expect(line.closest("[role=status]")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(writeBtn().disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check again" })); });
    await screen.findByText(/Nothing new yet\./);
    expect(screen.queryByText(/It still did not load/)).toBeNull();
    expect(st.posts).toBe(0);
  });

  it("a stale report says so and offers a fresh one; copy and print", async () => {
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
    const printed = vi.fn();
    vi.stubGlobal("print", printed);
    mount({ get: { report: REPORT, createdAt: "2026-12-20T10:00:00Z", stale: true } });
    await screen.findByText(/The calls or the record changed since/);
    expect(writeBtn().textContent).toBe("Write a fresh report");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Copy/ })); });
    expect((await screen.findByRole("status")).textContent).toBe("Copied.");
    expect(String((write.mock.calls[0] as unknown[])[0])).toContain("What the buyer said\n- They need it by March. (call 1 at 1:01)");
    fireEvent.click(screen.getByRole("button", { name: /Print/ }));
    expect(printed).toHaveBeenCalled();
    expect(document.documentElement.dataset.printOnly).toBe("research-report");
    expect(screen.getByRole("region", { name: "Research report" }).getAttribute("data-print-target")).toBe("research-report");
  });

  it("a copy that fails says so with role=alert", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    mount({ get: { report: REPORT, createdAt: "2026-12-20T10:00:00Z" } });
    const copyBtn = await screen.findByRole("button", { name: /Copy/ });
    await act(async () => { fireEvent.click(copyBtn); });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't copy. Select the report's text and copy it instead.");
  });
});

describe("reportText", () => {
  it("lists each section with what every point rests on, and skips empty sections", () => {
    const t = reportText(REPORT as never, "Research report on this deal", null);
    expect(t).toContain("Summary\n- Late-stage and slipping. (record: 2026-12-02: close date changed from 2027-01-15 to 2027-03-01)");
    expect(t).toContain("Open questions\n- Who signs? (call 2, line 9)");
    expect(t).not.toContain("Risks");
  });
});
