// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, act, within } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";

/**
 * C.A.R.E Summarize and Dissect run when their panel opens, and neither answer is saved (sweep 2026-12-26). Closing the
 * panel and opening it again paid for the whole run again. The hold now lives in ConversationsApp: a run still going is
 * waited on, a lost answer or the route's busy answer stays held (role="status") until that run has had time to finish,
 * then is freed with one role="alert" sentence and a button to ask again. A refusal says the route's sentence.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/care",
}));
vi.mock("../ReadPhasePanel", () => ({ ReadPhasePanel: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { ConversationsApp } from "../ConversationsApp";

afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const convo = {
  id: "a", companyId: "c1", status: "open", priority: "normal", subject: "Order for Alpha", assignedAgentId: null, aiResponding: false,
  snoozedUntil: null, supervisorGuidanceRequestedAt: null, slaFirstResponseMinutes: 60, firstMessageAt: null,
  lastMessageAt: "2026-12-15T00:00:00Z", firstResponseAt: null, resolvedAt: null, createdAt: "2026-12-15T00:00:00Z",
};
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function serve(tool: "summarize" | "dissect", post: () => Promise<Response>) {
  const paid: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (url === `/api/care/agent/conversations/a/${tool}` && init?.method === "POST") {
      paid.push(url);
      return post();
    }
    if (url.startsWith("/api/me/identity")) return ok({ userId: "u1", role: "admin" });
    if (url.startsWith("/api/care/agent/inbox")) return ok({ conversations: [convo] });
    if (url === "/api/care/agent/conversations/a") {
      return ok({ messages: [{ id: "m1", authorType: "customer", authorId: null, body: "My invoice is wrong", isInternalNote: false, createdAt: "2026-12-15T00:00:00Z" }] });
    }
    if (url.endsWith("/events")) return ok({ events: [] });
    return ok({});
  }));
  return paid;
}

const TOOLS = [
  { tool: "summarize" as const, open: "Summarize", panel: "Summary", what: "The summary", again: "Summarize again", answer: { summary: "The customer says the invoice is wrong." }, shown: "The customer says the invoice is wrong." },
  { tool: "dissect" as const, open: "Dissect", panel: "Dissect", what: "The dissection", again: "Dissect again", answer: { dissect: { hasSignal: false } }, shown: /Not enough in this thread yet/ },
];

async function openPanel(open: string, panel: string) {
  await screen.findByText("My invoice is wrong");
  // Dissect sits behind Agent Tools in the header.
  if (!screen.queryAllByRole("button", { name: open }).length) fireEvent.click(screen.getByRole("button", { name: /Agent Tools/ }));
  fireEvent.click(screen.getAllByRole("button", { name: open })[0]!);
  return screen.findByRole("dialog", { name: panel });
}
function closePanel(panel: string) {
  fireEvent.click(within(screen.getByRole("dialog", { name: panel })).getByRole("button", { name: "Close" }));
}

describe.each(TOOLS)("C.A.R.E $open: a run that pays when its panel opens", (t) => {
  const held = (busy: boolean) => heldRunLine({ busy }, t.what, "it is not asked for again");

  it("a lost answer is held across closing and opening the panel, then freed with a way to ask again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let lose = true;
    const paid = serve(t.tool, async () => {
      if (lose) throw new TypeError("Failed to fetch");
      return ok(t.answer);
    });
    render(<ConversationsApp initialId="a" />);
    let dialog = await openPanel(t.open, t.panel);
    expect((await within(dialog).findByText(held(false))).getAttribute("role")).toBe("status");
    closePanel(t.panel);
    dialog = await openPanel(t.open, t.panel);
    expect(await within(dialog).findByText(held(false))).toBeTruthy();
    expect(paid).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(76_000); });
    const freed = await within(dialog).findByText((_, el) => el?.tagName === "P" && (el.textContent ?? "").startsWith(freedRunLine(t.what)));
    expect(freed.getAttribute("role")).toBe("alert");
    lose = false;
    fireEvent.click(within(freed).getByRole("button", { name: t.again }));
    expect(await within(dialog).findByText(t.shown)).toBeTruthy();
    expect(paid).toHaveLength(2);
  });

  it("closed and opened again while the first run is still going: it waits on that run and shows its answer, paying once", async () => {
    let answer: (r: Response) => void = () => {};
    const paid = serve(t.tool, () => new Promise<Response>((r) => { answer = r; }));
    render(<ConversationsApp initialId="a" />);
    await openPanel(t.open, t.panel);
    await waitFor(() => expect(paid).toHaveLength(1));
    closePanel(t.panel);
    const dialog = await openPanel(t.open, t.panel);
    await act(async () => { answer(ok(t.answer)); });
    expect(await within(dialog).findByText(t.shown)).toBeTruthy();
    expect(paid).toHaveLength(1);
  });

  it("the route's busy answer holds it with the busy line, and opening it again pays for nothing", async () => {
    const paid = serve(t.tool, async () => ok({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    render(<ConversationsApp initialId="a" />);
    let dialog = await openPanel(t.open, t.panel);
    expect((await within(dialog).findByText(held(true))).getAttribute("role")).toBe("status");
    closePanel(t.panel);
    dialog = await openPanel(t.open, t.panel);
    expect(await within(dialog).findByText(held(true))).toBeTruthy();
    expect(paid).toHaveLength(1);
  });

  it("a refusal says the route's sentence and holds nothing", async () => {
    serve(t.tool, async () => ok({ error: "Conversation not found." }, 404));
    render(<ConversationsApp initialId="a" />);
    const dialog = await openPanel(t.open, t.panel);
    const said = await within(dialog).findByText(/Conversation not found\./);
    expect(said.getAttribute("role")).toBe("alert");
    expect(within(dialog).queryByText(held(false))).toBeNull();
  });
});
