// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

/**
 * Engage's paid runs that save nothing (sweep 2026-12-26): the tone rewrite in a step's email, the flow draft and the
 * agent draft. A lost answer may still be a paid run on its way, so its control is held with a role="status" line until
 * the route's minute plus the margin has passed since the press, then freed with one role="alert" sentence. A 504 says
 * the run was stopped before it let go of its claim, so it is held until that claim goes stale (review round 47). Nothing the rep typed is changed by a lost answer, and an email changed while it
 * was being rewritten keeps the rep's words.
 */
const lead = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => lead.on, useCurrentUserRole: () => (lead.on ? "Manager" : "Member"), isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  lead.on = false;
});

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const STEP = {
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 1,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Hi Dana", text: "Hello Dana, following up on our call today." },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true,
};

function serve(url: string, posts: Array<() => Promise<Response>>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const at = String(u);
    if (init?.method === "POST") {
      if (at !== url) return json({ ok: true });
      paid.push(JSON.parse(String(init.body ?? "{}")));
      const next = posts.shift();
      return next ? next() : json({}, 500);
    }
    if (at.includes("/enrolments")) return json({ items: [STEP], outcomes: [], viewerId: "me" });
    if (at === "/api/coach/remote/agents") return json({ agents: [], runs: [], decisions: [], viewerId: "me" });
    if (at.includes("/prospects")) return json({ prospects: [] });
    if (at.includes("/api/team")) return json({ members: [] });
    if (at.includes("/on-demand-agents")) return json({ agents: [] });
    if (at.includes("/trackers")) return json({ trackers: [] });
    return json({ flows: [] });
  }));
  return paid;
}

describe("the tone rewrite in a step's email", () => {
  const WHAT = "The rewrite";
  const OFF = "the tone menu stays off";
  const tone = () => screen.getByRole("combobox", { name: "Change the tone" }) as HTMLSelectElement;
  const box = () => screen.getByRole("textbox", { name: "Email draft" }) as HTMLTextAreaElement;
  const firstRewrite = async () => {
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Change the tone" }), { target: { value: "shorter" } });
    await waitFor(() => expect(box().value).toBe("Hi Dana, quick follow up."));
    fireEvent.change(box(), { target: { value: "Hi Dana, these are my own words now." } });
  };
  it("no answer: the tone menu is held with a status line until the minute plus the margin, then freed; the typed email is untouched", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve("/api/coach/remote/engage/rephrase", [async () => json({ text: "Hi Dana, quick follow up." }), async () => { throw new TypeError("Failed to fetch"); }]);
    await firstRewrite();
    fireEvent.change(tone(), { target: { value: "formal" } });
    const line = await screen.findByText(heldRunLine({ busy: false }, WHAT, OFF));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(() => expect(tone().disabled).toBe(true));
    expect(box().value).toBe("Hi Dana, these are my own words now.");
    expect(screen.queryByText(/Couldn't reach the server/)).toBeNull();
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(tone().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(WHAT));
    expect(freed.getAttribute("role")).toBe("alert");
    expect(tone().disabled).toBe(false);
    expect(box().value).toBe("Hi Dana, these are my own words now.");
    expect(paid).toHaveLength(2);
  });
  it("a 504 says the run stopped: held until the server lets go of its run, and the email is untouched", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve("/api/coach/remote/engage/rephrase", [async () => json({ text: "Hi Dana, quick follow up." }), async () => json({}, 504)]);
    await firstRewrite();
    // Review round 47: the platform stopped the run before it released its claim, so the control stays held until that
    // claim goes stale (60 s + 60 s from the press, plus the margin), past the old minute-and-a-quarter.
    fireEvent.change(tone(), { target: { value: "formal" } });
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, WHAT, OFF), { exact: false })).getAttribute("role")).toBe("status");
    expect(tone().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime((60 + 15 + 5) * 1000); });
    expect(tone().disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - (60 + 15 + 5) * 1000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(tone().disabled).toBe(false));
    expect(box().value).toBe("Hi Dana, these are my own words now.");
  });
  it("the route's busy answer holds the tone menu with the busy line", async () => {
    serve("/api/coach/remote/engage/rephrase", [async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409)]);
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Change the tone" }), { target: { value: "shorter" } });
    expect((await screen.findByText(heldRunLine({ busy: true }, WHAT, OFF))).getAttribute("role")).toBe("status");
    expect(tone().disabled).toBe(true);
  });
  it("words changed while it was rewritten are kept, and the rewrite is not used", async () => {
    let answer: (r: Response) => void = () => {};
    serve("/api/coach/remote/engage/rephrase", [async () => json({ text: "Hi Dana, quick follow up." }), () => new Promise<Response>((r) => (answer = r))]);
    await firstRewrite();
    fireEvent.change(tone(), { target: { value: "formal" } });
    fireEvent.change(box(), { target: { value: "Typed while it was rewritten." } });
    await act(async () => answer(json({ text: "Dear Dana, a formal note." })));
    expect(await screen.findByText(/your words were kept and the rewrite was not used/)).toBeTruthy();
    expect(box().value).toBe("Typed while it was rewritten.");
  });
});

describe("the flow draft", () => {
  const WHAT = "The flow draft";
  const DESCRIBE = "Three emails a week apart after a demo";
  const open = async () => {
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Flows" }));
    fireEvent.click(await screen.findByRole("button", { name: /New flow/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Describe the flow" }), { target: { value: DESCRIBE } });
  };
  const button = () => screen.getByRole("button", { name: /Draft it|Drafting/ }) as HTMLButtonElement;
  it("no answer: held with a status line, freed with an alert after the minute plus the margin; the description stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve("/api/coach/remote/engage/flows/draft", [async () => { throw new TypeError("Failed to fetch"); }]);
    await open();
    fireEvent.click(button());
    expect((await screen.findByText(heldRunLine({ busy: false }, WHAT))).getAttribute("role")).toBe("status");
    expect(screen.queryByText("Couldn't reach the server. Try again.")).toBeNull();
    expect(button().disabled).toBe(true);
    fireEvent.click(button());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    expect(button().disabled).toBe(false);
    expect((screen.getByRole("textbox", { name: "Describe the flow" }) as HTMLTextAreaElement).value).toBe(DESCRIBE);
    expect(paid).toHaveLength(1);
  });
  it("a 504 holds it until the server lets go of its run", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve("/api/coach/remote/engage/flows/draft", [async () => json({}, 504)]);
    await open();
    // Review round 47: the platform stopped the run before it released its claim, so the control stays held until that
    // claim goes stale (60 s + 60 s from the press, plus the margin), past the old minute-and-a-quarter.
    fireEvent.click(button());
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, WHAT), { exact: false })).getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime((60 + 15 + 5) * 1000); });
    expect(button().disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - (60 + 15 + 5) * 1000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(button().disabled).toBe(false));
  });
});

describe("the agent draft", () => {
  const WHAT = "The agent draft";
  const DESCRIBE = "When a deal over 10,000 reaches Proposal, tell me";
  const open = async () => {
    lead.on = true;
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Describe an agent" }), { target: { value: DESCRIBE } });
  };
  const button = () => screen.getByRole("button", { name: /^(Draft it|Drafting…)$/ }) as HTMLButtonElement;
  it("no answer: held with a status line, freed with an alert after the minute plus the margin; the words stay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve("/api/coach/remote/agents/draft", [async () => { throw new TypeError("Failed to fetch"); }]);
    await open();
    fireEvent.click(button());
    expect((await screen.findByText(heldRunLine({ busy: false }, WHAT))).getAttribute("role")).toBe("status");
    expect(screen.queryByText("Couldn't reach the server.")).toBeNull();
    expect(button().disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Describe an agent" }), { key: "Enter" });
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(6_000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    expect(button().disabled).toBe(false);
    expect((screen.getByRole("textbox", { name: "Describe an agent" }) as HTMLInputElement).value).toBe(DESCRIBE);
    expect(paid).toHaveLength(1);
  });
  it("a 504 holds it until the server lets go of its run", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve("/api/coach/remote/agents/draft", [async () => json({}, 504)]);
    await open();
    // Review round 47: the platform stopped the run before it released its claim, so the control stays held until that
    // claim goes stale (60 s + 60 s from the press, plus the margin), past the old minute-and-a-quarter.
    fireEvent.click(button());
    expect((await screen.findByText(heldRunLine({ busy: false, stopped: true }, WHAT), { exact: false })).getAttribute("role")).toBe("status");
    expect(button().disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime((60 + 15 + 5) * 1000); });
    expect(button().disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(WHAT))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(60) + LOST_MARGIN_MS - (60 + 15 + 5) * 1000 + 2000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    await waitFor(() => expect(button().disabled).toBe(false));
  });
});
