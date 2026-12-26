// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 60: snoozing or pausing a step moves its card to "Coming up and paused", and Order regroups the list,
 * so the card remounts. Its paid AI draft was thrown away each time. The card now keeps its draft in this tab, keyed by
 * enrolment and step, clears it on Mark sent, and marks a paid draft as saved nowhere only when keeping it failed.
 * The last group kills three survivors of the paid mark (M8, M9, M10) with keeping switched off.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

const PREFIX = "elostate-engage-draft:";
type Over = { enrolmentId?: string; dealName?: string; prospectId?: string; snoozed?: boolean; paused?: boolean };
const item = (o: Over = {}) => ({
  enrolmentId: o.enrolmentId ?? "e1", flowName: "After the call", prospectId: o.prospectId ?? "d1", dealName: o.dealName ?? "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: o.paused ? "paused" : "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: o.snoozed ? new Date(Date.now() + 3 * 86_400_000).toISOString() : new Date(Date.now() - 60_000).toISOString(), overdue: !o.snoozed && !o.paused,
  snoozedUntil: o.snoozed ? new Date(Date.now() + 3 * 86_400_000).toISOString() : null,
});
const TEMPLATES = [{ id: "t1", kind: "template", name: "After demo", subject: "Next", body: "Hi {first_name}", isCompany: true, mine: false, updatedAt: "x" }];
const marked = () => document.querySelector('[data-unsent="result"]') !== null;
const AI = "Hi Dana, AI-written follow-up.";

type St = { items: () => unknown[]; drafts: number; posts: Array<{ kind?: string }> };
function serve(items: (st: St) => unknown[], onPost?: (body: { kind?: string; action?: string }, st: St) => void) {
  const st: St = { items: () => items(st), drafts: 0, posts: [] };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST" && u === "/api/coach/remote/engage/draft") { st.drafts++; return new Response(JSON.stringify({ draft: AI })); }
    if (init?.method === "POST" && u === "/api/coach/remote/engage/rephrase") return new Response(JSON.stringify({ text: "Dana, shorter." }));
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { kind?: string };
      st.posts.push(body);
      onPost?.(body, st);
      return new Response(JSON.stringify({ ok: true }));
    }
    if (u.includes("/templates")) return new Response(JSON.stringify({ templates: TEMPLATES }));
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: st.items(), outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
  return st;
}
/** Keeping the draft fails, as in private mode or a full store: only the engage draft keys refuse. */
function keepingFails() {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (k.startsWith(PREFIX)) throw new Error("QuotaExceededError");
    return real.call(this, k, v);
  });
}

beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); window.localStorage.clear(); });

describe("an Engage step card keeps its draft across a remount (cross-exam round 60)", () => {
  it("snoozing moves the card to 'Coming up and paused' and the paid draft comes with it, not paid for again", async () => {
    let snoozed = false;
    const st = serve(() => [item({ snoozed })], (b) => { if (b.kind === "snooze") snoozed = true; });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    expect(await screen.findByDisplayValue(AI)).toBeTruthy();
    expect(marked()).toBe(false); // kept in this tab, so it does not hold the update
    fireEvent.change(screen.getByLabelText("Snooze this step"), { target: { value: "3" } });
    await screen.findByText(/Coming up and paused/);
    await waitFor(() => expect(screen.getByText(/Snoozed until/)).toBeTruthy());
    expect(screen.getByDisplayValue(AI)).toBeTruthy();
    expect(st.drafts).toBe(1);
    expect(marked()).toBe(false);
  });

  it("pausing keeps the draft and its rewrite (with Undo the rewrite)", async () => {
    let paused = false;
    serve(() => [item({ paused })], (b) => { if (b.kind === "pause") paused = true; });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    fireEvent.change(screen.getByLabelText("Change the tone"), { target: { value: "shorter" } });
    await screen.findByDisplayValue("Dana, shorter.");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await screen.findByText(/Coming up and paused/);
    expect(await screen.findByDisplayValue("Dana, shorter.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo the rewrite" }));
    expect(screen.getByDisplayValue(AI)).toBeTruthy();
  });

  it("switching Order regroups the list and keeps each card's draft", async () => {
    serve(() => [item(), item({ enrolmentId: "e2", dealName: "Beta", prospectId: "d2" })]);
    render(<RemoteEngage />);
    const buttons = await screen.findAllByRole("button", { name: "Draft from the last call" });
    fireEvent.click(buttons[0]!);
    await screen.findByDisplayValue(AI);
    fireEvent.click(screen.getByRole("button", { name: "By deal" }));
    await screen.findByRole("region", { name: "Acme" });
    expect(screen.getByDisplayValue(AI)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "By account" }));
    expect(await screen.findByDisplayValue(AI)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Draft from the last call" })).toHaveLength(1);
  });

  it("Mark sent clears the kept draft", async () => {
    serve(() => [item()]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    await waitFor(() => expect(window.sessionStorage.getItem(`${PREFIX}e1:0`)).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Mark sent" }));
    await waitFor(() => expect(window.sessionStorage.getItem(`${PREFIX}e1:0`)).toBeNull());
    await new Promise((r) => setTimeout(r, 30));
    expect(window.sessionStorage.getItem(`${PREFIX}e1:0`)).toBeNull(); // not written back after it was cleared
  });

  it("a draft kept more than a day ago is dropped, not shown", async () => {
    window.sessionStorage.setItem(`${PREFIX}e1:0`, JSON.stringify({ draft: "Old draft", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, savedAt: Date.now() - 25 * 3_600_000 }));
    serve(() => [item()]);
    render(<RemoteEngage />);
    expect(await screen.findByRole("button", { name: "Draft from the last call" })).toBeTruthy();
    expect(screen.queryByDisplayValue("Old draft")).toBeNull();
    expect(window.sessionStorage.getItem(`${PREFIX}e1:0`)).toBeNull();
  });

  it("a draft read back after a remount is still paid for: if keeping it then fails, it is marked", async () => {
    let snoozed = false;
    serve(() => [item({ snoozed })], (b) => { if (b.kind === "snooze") snoozed = true; });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    fireEvent.change(screen.getByLabelText("Snooze this step"), { target: { value: "3" } });
    await screen.findByText(/Coming up and paused/);
    const box = await screen.findByDisplayValue(AI);
    expect(marked()).toBe(false);
    keepingFails();
    fireEvent.change(box, { target: { value: `${AI} Thanks.` } });
    await waitFor(() => expect(marked()).toBe(true));
  });

  it("when keeping fails, a paid draft on screen is marked as saved nowhere", async () => {
    keepingFails();
    serve(() => [item()]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    await waitFor(() => expect(marked()).toBe(true));
  });
});

describe("the paid mark with keeping off (cross-exam round 60 survivors)", () => {
  it("M8: once Mark sent saves, the draft is no longer marked, even while the card is still shown", async () => {
    keepingFails();
    serve(() => [item()]); // the reload returns the same step, so the card stays
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    await waitFor(() => expect(marked()).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Mark sent" }));
    await waitFor(() => expect(marked()).toBe(false));
    expect(screen.getByDisplayValue(AI)).toBeTruthy();
  });

  it("M9: undoing a rewrite of the flow's own text puts back an email that was never paid for", async () => {
    keepingFails();
    serve(() => [item()]);
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Change the tone"), { target: { value: "shorter" } });
    await screen.findByDisplayValue("Dana, shorter.");
    await waitFor(() => expect(marked()).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Undo the rewrite" }));
    expect(screen.getByDisplayValue("Body of the flow step")).toBeTruthy();
    await waitFor(() => expect(marked()).toBe(false));
  });

  it("M9: undoing a rewrite of a paid draft puts back the paid draft, still marked", async () => {
    keepingFails();
    serve(() => [item()]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    fireEvent.change(screen.getByLabelText("Change the tone"), { target: { value: "shorter" } });
    await screen.findByDisplayValue("Dana, shorter.");
    fireEvent.click(screen.getByRole("button", { name: "Undo the rewrite" }));
    expect(screen.getByDisplayValue(AI)).toBeTruthy();
    await waitFor(() => expect(marked()).toBe(true));
  });

  it("M10: a template that replaces a paid draft clears the mark", async () => {
    keepingFails();
    serve(() => [item()]);
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from the last call" }));
    await screen.findByDisplayValue(AI);
    await waitFor(() => expect(marked()).toBe(true));
    fireEvent.change(await screen.findByLabelText("Use a template"), { target: { value: "t1" } });
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hi Dana");
    await waitFor(() => expect(marked()).toBe(false));
  });
});
