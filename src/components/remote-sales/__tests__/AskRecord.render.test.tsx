// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { ASK_MAX_S, AskRecord, recordReads, recordStarters } from "../AskRecord";
import { RemoteContact } from "../RemoteContact";
import { RemoteAccount } from "../RemoteAccount";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@telnyx/webrtc", () => ({ TelnyxRTC: class { remoteElement: unknown = null; on() { return this; } async connect() {} async disconnect() {} } }));

/**
 * Ask about someone with no calls (C-AI-36, 2026-12-26): the record-only Ask on the contact page. The question goes with
 * the contact and no calls; the answer is shown and never saved; a lost answer holds that question until the route's
 * run has had time to finish (120 s + 15 s) and says so; a refusal is said in the route's own sentence.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const Q = "Where do Ana's deals stand, and what is the next step?";

describe("AskRecord", () => {
  it("allowed: a starter asks about the contact with no calls, and the answer is shown", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ answer: "Champion on Acme renewal (contact record).", chatId: null, citations: [], recordOnly: true })));
    vi.stubGlobal("fetch", f);
    render(<AskRecord subject={{ kind: "contact", id: "k1", name: "Ana" }} />);
    fireEvent.click(screen.getByRole("button", { name: Q }));
    expect(await screen.findByText("Champion on Acme renewal (contact record).")).toBeTruthy();
    const [url, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe("/api/coach/remote/ask");
    expect(JSON.parse(String(init.body))).toEqual({ question: Q, contactId: "k1" });
  });
  it("a lost answer holds the question with a status line, sends nothing on a second press, and frees it after the run's window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    render(<AskRecord subject={{ kind: "contact", id: "k1", name: "Ana" }} />);
    fireEvent.click(screen.getByRole("button", { name: Q }));
    const held = await screen.findByRole("status");
    expect(held.textContent).toMatch(/may still be being written, so asking it again stays off/);
    fireEvent.change(screen.getByRole("textbox", { name: "Question about Ana" }), { target: { value: Q } });
    expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByRole("button", { name: "Ask" }).closest("form")!);
    expect(f).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime((ASK_MAX_S + 15) * 1000 + 1000); });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/has had time to finish, and it isn't saved, so you can ask for it again/);
    expect((screen.getByRole("button", { name: "Ask" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("refused: the route's sentence for someone with nothing on record is said, as an alert", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Nothing is on record for this person yet: no deal you can see, no change and nothing logged. Add them to a deal or log a call first." }), { status: 409 })));
    render(<AskRecord subject={{ kind: "contact", id: "k1", name: "Ana" }} />);
    fireEvent.click(screen.getByRole("button", { name: Q }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Nothing is on record for this person yet/);
  });
  it("a busy answer (409 building) holds the question as already being written", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 })));
    render(<AskRecord subject={{ kind: "contact", id: "k1", name: "Ana" }} />);
    fireEvent.click(screen.getByRole("button", { name: Q }));
    expect((await screen.findByRole("status")).textContent).toMatch(/already being written/);
  });
});

describe("AskRecord for a deal or an account (C-AI-36, 2026-12-26)", () => {
  it("a deal's question goes with prospectId and no calls; an account's with accountId; each is held under its own key", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ answer: "At Demo since Dec 4 (deal record).", chatId: null, citations: [], recordOnly: true })));
    vi.stubGlobal("fetch", f);
    render(<AskRecord subject={{ kind: "deal", id: "p1", name: "Acme renewal" }} />);
    expect(screen.getByText(/No calls on Acme renewal yet, so this reads the deal's record only/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Where does this deal stand, and what is the next step?" }));
    expect(await screen.findByText("At Demo since Dec 4 (deal record).")).toBeTruthy();
    expect(JSON.parse(String((f.mock.calls[0]! as unknown as [string, RequestInit])[1].body))).toEqual({ question: "Where does this deal stand, and what is the next step?", prospectId: "p1" });
    cleanup();
    render(<AskRecord subject={{ kind: "account", id: "a1", name: "Acme" }} />);
    expect(screen.getByRole("textbox", { name: "Question about Acme" }).getAttribute("placeholder")).toBe("Ask about this account's record");
    fireEvent.click(screen.getByRole("button", { name: "Where do this account's deals stand?" }));
    await screen.findByText("At Demo since Dec 4 (deal record).");
    expect(JSON.parse(String((f.mock.calls[1]! as unknown as [string, RequestInit])[1].body))).toEqual({ question: "Where do this account's deals stand?", accountId: "a1" });
  });
  it("says what each kind's record holds, with its own starters", () => {
    expect(recordReads({ kind: "contact", id: "k", name: "Ana" })).toMatch(/^No calls with Ana yet, so this reads their record only/);
    expect(recordReads({ kind: "deal", id: "p", name: "Roof" })).toMatch(/^No calls on Roof yet, so this reads the deal's record only/);
    expect(recordReads({ kind: "account", id: "a", name: "Acme" })).toMatch(/^No calls with Acme yet, so this reads the account's record only/);
    expect(new Set(["contact", "deal", "account"].map((kind) => recordStarters({ kind: kind as "deal", id: "x", name: "N" })[0])).size).toBe(3);
  });
});

describe("RemoteAccount and calls (C-AI-36, 2026-12-26)", () => {
  const ACC = (calls: unknown[]) => ({
    account: { id: "a1", name: "Acme" },
    deals: [{ id: "d1", name: "Renewal", status: "open", stage_label: "Demo", amount: null, close_date: null, last_call_at: null, next_call_date: null }],
    contacts: [],
    timeline: [{ kind: "activity", at: "2026-12-01T00:00:00Z", dealId: "d1", what: "email_received", source: "HubSpot" }],
    calls,
  });
  const stub = (calls: unknown[]) => vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u) === "/api/coach/remote/accounts/a1" ? new Response(JSON.stringify(ACC(calls))) : new Response(JSON.stringify({})))));
  it("with no calls, offers Ask about the account's record", async () => {
    stub([]);
    render(<RemoteAccount id="a1" />);
    expect(await screen.findByText(/No calls with Acme yet, so this reads the account's record only/)).toBeTruthy();
  });
  it("with a call, the record-only Ask is not shown", async () => {
    stub([{ kind: "call", at: "2026-11-20T10:00:00Z", sessionId: "s1", label: "Discovery", channel: "phone", dealId: "d1", contactIds: [] }]);
    render(<RemoteAccount id="a1" />);
    await screen.findByText("Acme");
    expect(screen.queryByText(/No calls with Acme yet/)).toBeNull();
  });
});

describe("RemoteContact with no calls (C-AI-36, 2026-12-26)", () => {
  const DATA = {
    contact: { id: "k1", name: "Ana", title: "CFO", rank: "c_level", email: null, phone: null },
    account: { id: "a1", name: "Acme" },
    deals: [{ id: "d1", name: "Roof", status: "open", stage: "Demo", amount: 5000, closeDate: null, role: "champion" }],
    dealNames: { d1: "Roof" },
    timeline: [{ kind: "deal", at: "2026-12-04T00:00:00Z", dealId: "d1", role: "champion" }],
    calls: [] as unknown[],
    doNotContact: { flag: null, optedOut: false },
  };
  const page = (calls: unknown[]) =>
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).startsWith("/api/coach/remote/contacts/k1")) return new Response(JSON.stringify({ ...DATA, calls }));
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      return new Response(JSON.stringify({}));
    }));
  it("offers Ask about their record when there are no calls", async () => {
    page([]);
    render(<RemoteContact id="k1" />);
    expect(await screen.findByRole("region", { name: "Ask about Ana" })).toBeTruthy();
    expect(screen.getByText(/No calls with Ana yet, so this reads their record only/)).toBeTruthy();
  });
  it("with calls, the calls Ask is shown and not the record-only one", async () => {
    page([{ kind: "call", at: "2026-12-06T10:00:00Z", sessionId: "s1", label: "Ana", channel: "video" }]);
    render(<RemoteContact id="k1" />);
    await screen.findByText("Timeline");
    expect(screen.queryByText(/No calls with Ana yet/)).toBeNull();
  });
});
