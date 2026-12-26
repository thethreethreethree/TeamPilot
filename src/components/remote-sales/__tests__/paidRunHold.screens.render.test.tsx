// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";

/**
 * Paid runs whose answer is never saved (sweep 2026-12-25): the Engage draft, a battlecard, the detractor read, a deal's
 * email draft, the accounts Ask and the pipeline Ask. A lost answer, or the route's 409 busy answer, holds that button
 * with a role="status" line until the route's minute plus the margin has passed since the press, then frees it with one
 * role="alert" sentence; one press pays for one run. A refusal with a sentence is said and frees it at once.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { HiddenDetractors } from "../HiddenDetractors";
import { RenewalDraft } from "../RenewalDraft";
import { MarketView } from "../MarketView";
import { RemoteEngage } from "../RemoteEngage";
import { AskAccounts, ACCOUNT_STARTERS } from "../AskAccounts";
import { AskPipeline } from "../RemotePipeline";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
});

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const MARKET = { calls: 10, withIntel: 9, closed: 0, winRate: null, topics: [], competitors: [{ name: "Spectrum", calls: 4, share: 0.4, closed: 0, winRate: null, weeks: [] }] };
const STEP = {
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 1,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Hi Dana", text: "Hello" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true,
};
const PIPE_Q = "Which deals are at risk of slipping?";

// After a refusal the starters give way to the sentence; the question stays in the box, and Ask is free to send it.
const askAgain = () => screen.findByRole("button", { name: "Ask" }) as Promise<HTMLButtonElement>;
type Screen = { name: string; url: string; show: () => void; button: () => Promise<HTMLButtonElement>; what: string; off?: string; again?: () => Promise<HTMLButtonElement> };
const SCREENS: Screen[] = [
  { name: "Engage draft", url: "/api/coach/remote/engage/draft", show: () => render(<RemoteEngage />), button: () => screen.findByRole("button", { name: "Draft from the last call" }) as Promise<HTMLButtonElement>, what: "The draft" },
  { name: "Battlecard", url: "/api/coach/remote/market/battlecard", show: () => render(<MarketView module="remote_sales" />), button: () => screen.findByRole("button", { name: "Battlecard" }) as Promise<HTMLButtonElement>, what: "The battlecard for Spectrum", off: "its button stays off" },
  { name: "Hidden detractors", url: "/api/coach/remote/prospects/d1/detractors", show: () => render(<HiddenDetractors dealId="d1" />), button: () => screen.findByRole("button", { name: /Look for hidden detractors/ }) as Promise<HTMLButtonElement>, what: "The read of this deal's calls" },
  { name: "Deal email draft", url: "/api/coach/remote/prospects/d1/renewal-draft", show: () => render(<RenewalDraft dealId="d1" closeDate={null} contacts={[]} />), button: () => screen.findByRole("button", { name: /Draft the renewal email/ }) as Promise<HTMLButtonElement>, what: "The draft" },
  { name: "Accounts Ask", url: "/api/coach/remote/ask-accounts", show: () => render(<AskAccounts scope="mine" />), button: () => screen.findByRole("button", { name: ACCOUNT_STARTERS[0] }) as Promise<HTMLButtonElement>, what: `The answer to “${ACCOUNT_STARTERS[0]}”`, off: "asking it again stays off", again: askAgain },
  { name: "Pipeline Ask", url: "/api/coach/remote/ask-pipeline", show: () => render(<AskPipeline scope="mine" onOpen={() => {}} />), button: () => screen.findByRole("button", { name: PIPE_Q }) as Promise<HTMLButtonElement>, what: `The answer to “${PIPE_Q}”`, off: "asking it again stays off", again: askAgain },
];

function serve(s: Screen, post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    const url = String(u);
    if (init?.method === "POST") {
      if (url !== s.url) return json({ ok: true });
      paid.push(JSON.parse(String(init.body ?? "{}")));
      return post();
    }
    if (url.includes("/market/topic-groups")) return json({ canManage: false, groups: [] });
    if (url.startsWith("/api/coach/remote/market")) return json(MARKET);
    if (url.includes("/enrolments")) return json({ items: [STEP], outcomes: [], viewerId: "me" });
    if (url.includes("/api/team")) return json({ members: [] });
    return json({ flows: [] });
  }));
  return paid;
}

describe.each(SCREENS)("$name: a paid run whose answer was lost", (s) => {
  const held = (busy: boolean) => heldRunLine({ busy }, s.what, s.off);
  it("no answer holds that button with a status line, until the route's minute plus the margin has passed; then it is freed and said", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(s, async () => { throw new TypeError("Failed to fetch"); });
    s.show();
    fireEvent.click(await s.button());
    const line = await screen.findByText(held(false));
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(async () => expect((await s.button()).disabled).toBe(true));
    fireEvent.click(await s.button());
    await act(async () => { vi.advanceTimersByTime(70_000); });
    expect((await s.button()).disabled).toBe(true);
    expect(screen.queryByText(freedRunLine(s.what))).toBeNull();
    await act(async () => { vi.advanceTimersByTime(6_000); });
    const freed = await screen.findByText(freedRunLine(s.what));
    expect(freed.getAttribute("role")).toBe("alert");
    expect((await s.button()).disabled).toBe(false);
    expect(screen.queryByText(held(false))).toBeNull();
    expect(paid).toHaveLength(1);
  });
  it("a gateway's error with no sentence holds it the same way", async () => {
    serve(s, async () => json({}, 502));
    s.show();
    fireEvent.click(await s.button());
    expect(await screen.findByText(held(false))).toBeTruthy();
    expect((await s.button()).disabled).toBe(true);
  });
  it("the route's busy answer holds it with the busy line, and pays for nothing more", async () => {
    const paid = serve(s, async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    s.show();
    fireEvent.click(await s.button());
    const line = await screen.findByText(held(true));
    expect(line.getAttribute("role")).toBe("status");
    expect((await s.button()).disabled).toBe(true);
    expect(paid).toHaveLength(1);
  });
  it("a refusal with a sentence is said, and the button is free", async () => {
    serve(s, async () => json({ error: "That isn't available right now." }, 404));
    s.show();
    fireEvent.click(await s.button());
    expect(await screen.findByText("That isn't available right now.")).toBeTruthy();
    await waitFor(async () => expect((await (s.again ?? s.button)()).disabled).toBe(false));
    expect(screen.queryByText(held(false))).toBeNull();
  });
});

// Review round 49: a hold lived in memory only, so a reload within a stopped run's hold freed the button; the next press
// met the server's claim (409, nothing paid) and the screen called the stopped run "already being written".
describe.each(SCREENS)("$name: a reload within a stopped run's hold", (s) => {
  it("the hold comes back after a reload: the stopped line with when it comes back, and a press sends nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(s, async () => new Response("", { status: 504 }));
    s.show();
    fireEvent.click(await s.button());
    const stopped = await screen.findByText((_, el) => el?.getAttribute("role") === "status" && (el.textContent ?? "").startsWith(`${s.what} stopped before it finished`));
    expect(stopped.textContent).toMatch(/ It comes back (in about a minute|by .+)\.$/);
    cleanup();
    s.show();
    const again = await screen.findByText((_, el) => el?.getAttribute("role") === "status" && (el.textContent ?? "").startsWith(`${s.what} stopped before it finished`));
    expect(again.getAttribute("role")).toBe("status");
    const button = await s.button();
    expect(button.disabled).toBe(true);
    button.disabled = false;
    fireEvent.click(button);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(paid).toHaveLength(1);
    expect(screen.queryByText(/already being written/)).toBeNull();
  });
});
