// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { DRAFT_FREED, DRAFT_READ_FAILED, SAVE_UNREAD, PlaybookDraft } from "../PlaybookDraft";
import { PlaybookPicker } from "../DealBoard";

/**
 * Draft from our won deals (Gong C-PLAT-04 (2026-12-26)): a free read on open and nothing paid until pressed; the draft
 * shows each element's counts and cited moments and the lost-deal patterns; names and questions are edited and elements
 * removed; only "Use as our playbook" sets it, with the playbooks route's custom body; a lost answer holds the button;
 * a failed read holds it behind a Try again that only reads; a save with no answer reads the playbook back first.
 */
afterEach(() => {
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const INFO = { sample: { won: 6, lost: 2, calls: 8 }, minWon: 5, canDraft: true };
const DRAFT = {
  draft: {
    elements: [
      { letter: "EB", name: "Economic buyer", question: "Who signs?", established: "Reps asked who signs the contract.", won: 4, lost: 1, cites: [{ sessionId: "s1", seq: 3, atMs: 61000 }, { sessionId: "s9", seq: 2, atMs: null }] },
      { letter: "T", name: "Timeline", question: "When must it be live?", established: "A go-live date was named.", won: 3, lost: 0, cites: [{ sessionId: "s2", seq: 1, atMs: 5000 }] },
    ],
    failures: [{ text: "No decision date was set.", lost: 2, cites: [{ sessionId: "s9", seq: 4, atMs: 125000 }] }],
  },
  sample: { won: 6, lost: 2, calls: 8 },
  writtenAt: "2026-12-26T10:00:00Z",
};
type Mode = { get?: "ok" | "fail" | "signedOut" | "tooFew"; post?: "ok" | "drop" | "busy" | "refused"; save?: "ok" | "504"; reread?: "fail" | "shows" | "absent" | "otherElements" };
function stub(mode: Mode) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const f = vi.fn(async (u: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const url = String(u);
    calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
    if (url === "/api/coach/remote/playbooks/draft" && method === "GET") {
      if (mode.get === "fail") return new Response("{}", { status: 500 });
      if (mode.get === "signedOut") return new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 });
      if (mode.get === "tooFew") return new Response(JSON.stringify({ sample: { won: 3, lost: 1, calls: 4 }, minWon: 5, canDraft: false, tooFew: "A draft needs calls from at least 5 won deals, and there are 3 won deals with a call you can open from the last 12 months (and 1 lost deal). Link calls to your won deals, then draft again." }));
      return new Response(JSON.stringify(INFO));
    }
    if (url === "/api/coach/remote/playbooks/draft") {
      if (mode.post === "drop") throw new TypeError("Failed to fetch");
      if (mode.post === "busy") return new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 });
      if (mode.post === "refused") return new Response(JSON.stringify({ error: "The draft didn't come back usable, and nothing was saved. Try again." }), { status: 502 });
      return new Response(JSON.stringify(DRAFT));
    }
    if (url === "/api/coach/remote/playbooks" && method === "POST") {
      return mode.save === "504" ? new Response("<html>timeout</html>", { status: 504 }) : new Response(JSON.stringify({ ok: true }));
    }
    if (url === "/api/coach/remote/playbooks") {
      if (mode.reread === "fail") return new Response("{}", { status: 500 });
      const saved = { key: "custom", name: "From our won deals", elements: [{ letter: "EB", name: "Economic buyer", question: "Who signs?" }, { letter: "T", name: "Timeline", question: "When must it be live?" }] };
      const other = { ...saved, elements: [saved.elements[0]] };
      return new Response(JSON.stringify({ playbook: mode.reread === "shows" ? saved : mode.reread === "otherElements" ? other : { key: "bant", name: "BANT", elements: [] }, byType: {}, builtIns: {} }));
    }
    throw new Error(`unexpected ${method} ${url}`);
  });
  vi.stubGlobal("fetch", f);
  return { f, calls, mode };
}
const draftButton = () => screen.getByRole("button", { name: "Draft from our won deals" });
async function drafted(mode: Mode = {}, props: { dealType?: "" | "renewal"; onSaved?: () => void } = {}) {
  const s = stub(mode);
  render(<PlaybookDraft dealType={props.dealType ?? ""} onSaved={props.onSaved ?? (() => {})} />);
  await screen.findByText(/A draft reads 6 won and 2 lost deals, 8 calls/);
  fireEvent.click(draftButton());
  await screen.findByDisplayValue("Economic buyer");
  return s;
}

describe("PlaybookDraft", () => {
  it("on open: a free read only, nothing paid; says it shows what was heard, not what causes a win", async () => {
    const { calls } = stub({});
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    expect(await screen.findByText("A draft reads 6 won and 2 lost deals, 8 calls: the latest call on each.")).toBeTruthy();
    expect(calls).toEqual([{ url: "/api/coach/remote/playbooks/draft", method: "GET", body: undefined }]);
    expect(screen.getByText(/It shows what was heard and how often, not what causes a win\. It reads only the deals you can open, and the playbook you set applies to the whole company\. Nothing is set until you press Use as our playbook\./)).toBeTruthy();
    expect((draftButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("a press shows the sample, each element's counts and cited moments, and the lost-deal patterns; nothing is saved", async () => {
    const { calls } = await drafted();
    expect(calls.filter((c) => c.method === "POST")).toEqual([{ url: "/api/coach/remote/playbooks/draft", method: "POST", body: "{}" }]);
    expect(screen.getByText(/^Read 6 won and 2 lost deals, 8 calls: the latest call on each\./)).toBeTruthy();
    expect(screen.getByText(/^Heard on calls of 4 of 6 won deals and 1 of 2 lost deals read\./)).toBeTruthy();
    expect(screen.getByText("Heard on the won-deal calls: Reps asked who signs the contract.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "[1:01]" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1?t=61");
    expect(screen.getByRole("link", { name: "[line 2]" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s9");
    expect(screen.getByText("No decision date was set.")).toBeTruthy();
    expect(screen.getByText("(heard on calls of 2 of 2 lost deals read)")).toBeTruthy();
    expect(screen.getByRole("link", { name: "[2:05]" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s9?t=125");
    // The paid button is gone while a draft is open, so a second draft can never replace typed edits.
    expect(screen.queryByRole("button", { name: "Draft from our won deals" })).toBeNull();
    expect(calls.filter((c) => c.url === "/api/coach/remote/playbooks")).toEqual([]);
  });

  it("edits and removals go into Use as our playbook, which sends the custom body (with the deal type) and nothing before it", async () => {
    const saved = vi.fn();
    const { calls } = await drafted({}, { dealType: "renewal", onSaved: saved });
    fireEvent.change(screen.getByLabelText("Drafted element 1 name"), { target: { value: "Who signs" } });
    fireEvent.change(screen.getByLabelText("Drafted element 1 question"), { target: { value: "Who signs, and have we met them?" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove drafted element 2" }));
    expect(screen.queryByDisplayValue("Timeline")).toBeNull();
    fireEvent.change(screen.getByLabelText("Drafted playbook name"), { target: { value: "Our winners" } });
    expect(calls.filter((c) => c.url === "/api/coach/remote/playbooks")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Use as our playbook for Renewal deals" }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const sent = calls.filter((c) => c.url === "/api/coach/remote/playbooks" && c.method === "POST");
    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0]!.body!)).toEqual({ key: "custom", name: "Our winners", elements: [{ letter: "EB", name: "Who signs", question: "Who signs, and have we met them?" }], dealType: "renewal" });
  });

  it("an element left without a name keeps Use as our playbook off and says why; removing every element too", async () => {
    await drafted();
    fireEvent.change(screen.getByLabelText("Drafted element 2 name"), { target: { value: "  " } });
    expect(screen.getByText("Element 2 needs a name of 1–40 characters.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Use as our playbook" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Remove drafted element 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove drafted element 1" }));
    expect(screen.getByText("Add at least one element.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Use as our playbook" }) as HTMLButtonElement).disabled).toBe(true);
  });

  const HELD = /^The draft has not come back and is not saved, so Draft from our won deals stays off in case it is still being written, and comes back (by .+|in about a minute)\.$/;
  it("a lost answer holds the button with a status line until the route's time is up, then frees it with one alert; nothing is pressed twice", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const s = stub({ post: "drop" });
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    fireEvent.click(draftButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const line = screen.getByText(HELD);
    expect(line.getAttribute("role")).toBe("status");
    expect((draftButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(draftButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect((draftButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(DRAFT_FREED)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_500); });
    expect(screen.getByText(DRAFT_FREED).getAttribute("role")).toBe("alert");
    expect((draftButton() as HTMLButtonElement).disabled).toBe(false);
    expect(s.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("another run still going (409 building) holds the button with the busy line", async () => {
    stub({ post: "busy" });
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByText(/A draft reads/);
    fireEvent.click(draftButton());
    const line = await screen.findByText(/^A draft is already being written and is not saved, so Draft from our won deals stays off until that run has had time to finish/);
    expect(line.getAttribute("role")).toBe("status");
    expect((draftButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("a refusal with a sentence is said as an alert, and the button is free again", async () => {
    stub({ post: "refused" });
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByText(/A draft reads/);
    fireEvent.click(draftButton());
    const msg = await screen.findByText("The draft didn't come back usable, and nothing was saved. Try again.");
    expect(msg.getAttribute("role")).toBe("alert");
    expect((draftButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("a failed read holds the paid button behind a Try again that only reads; a second failure says so", async () => {
    const s = stub({ get: "fail" });
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    const line = await screen.findByText(DRAFT_READ_FAILED);
    const alert = line.closest("[role=alert]") as HTMLElement;
    expect(alert).toBeTruthy();
    expect((draftButton() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await within(alert).findByText(/It still did not load\./)).toBeTruthy();
    expect(s.calls.every((c) => c.method === "GET")).toBe(true);
    s.mode.get = "ok";
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/A draft reads 6 won and 2 lost deals/)).toBeTruthy();
    await waitFor(() => expect((draftButton() as HTMLButtonElement).disabled).toBe(false));
    expect(s.calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("a signed-out read offers Sign in", async () => {
    stub({ get: "signedOut" });
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });

  it("too few won deals says the counts as a status line and keeps the button off", async () => {
    stub({ get: "tooFew" });
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    const line = await screen.findByText(/^A draft needs calls from at least 5 won deals, and there are 3 won deals/);
    expect(line.getAttribute("role")).toBe("status");
    expect((draftButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("a save with no answer reads the playbook back before the button comes back, and never posts twice", async () => {
    const saved = vi.fn();
    const s = await drafted({ save: "504", reread: "fail" }, { onSaved: saved });
    fireEvent.click(screen.getByRole("button", { name: "Use as our playbook" }));
    const line = await screen.findByText(SAVE_UNREAD);
    const alert = line.closest("[role=alert]") as HTMLElement;
    expect((screen.getByRole("button", { name: "Use as our playbook" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Use as our playbook" }));
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await within(alert).findByText(/It still did not load\./)).toBeTruthy();
    s.mode.reread = "shows";
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(s.calls.filter((c) => c.url === "/api/coach/remote/playbooks" && c.method === "POST")).toHaveLength(1);
    // The kept draft is forgotten once the playbook shows it was set (cross-exam round 59).
    expect(window.sessionStorage.getItem("rss.playbook.draft.v1")).toBeNull();
  });

  it("a save with no answer that the playbook shows was not set says so and frees the button", async () => {
    await drafted({ save: "504", reread: "absent" });
    fireEvent.click(screen.getByRole("button", { name: "Use as our playbook" }));
    const msg = await screen.findByText("The server did not answer, and your playbook shows it was not set. You can use it now.");
    expect(msg.getAttribute("role")).toBe("alert");
    await waitFor(() => expect((screen.getByRole("button", { name: "Use as our playbook" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("a playbook of the same name with other elements is not this save", async () => {
    const saved = vi.fn();
    await drafted({ save: "504", reread: "otherElements" }, { onSaved: saved });
    fireEvent.click(screen.getByRole("button", { name: "Use as our playbook" }));
    expect(await screen.findByText("The server did not answer, and your playbook shows it was not set. You can use it now.")).toBeTruthy();
    expect(saved).not.toHaveBeenCalled();
  });

  it("typed edits stay until the manager discards the draft", async () => {
    await drafted();
    fireEvent.change(screen.getByLabelText("Drafted element 1 name"), { target: { value: "Who signs" } });
    expect(screen.getByDisplayValue("Who signs")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard this draft" }));
    expect(screen.queryByDisplayValue("Who signs")).toBeNull();
    expect(draftButton()).toBeTruthy();
  });

  it("sits next to the playbook picker and reads nothing until it is opened", async () => {
    const { calls } = stub({});
    render(<PlaybookPicker onSaved={() => {}} />);
    await screen.findByText(/Now: BANT/);
    expect(calls.some((c) => c.url === "/api/coach/remote/playbooks/draft")).toBe(false);
    const summary = screen.getByText("Draft from our won deals", { selector: "summary" });
    const details = summary.closest("details") as HTMLDetailsElement;
    act(() => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(await screen.findByText(/A draft reads 6 won and 2 lost deals/)).toBeTruthy();
    expect(calls.filter((c) => c.url === "/api/coach/remote/playbooks/draft")).toEqual([{ url: "/api/coach/remote/playbooks/draft", method: "GET", body: undefined }]);
  });
});

describe("a shown draft holds the automatic update (supervisor round 58)", () => {
  it("marks the page only once a draft is shown", async () => {
    const { hasUnsentTyping } = await import("@/lib/ui/unsentTyping");
    stub({});
    render(<PlaybookDraft dealType="" onSaved={() => {}} />);
    await screen.findByText(/A draft reads 6 won and 2 lost deals, 8 calls/);
    expect(hasUnsentTyping()).toBe(false);
    fireEvent.click(draftButton());
    await screen.findByLabelText("Drafted element 1 name");
    // Kept in session storage, so it no longer holds the update (cross-exam round 59).
    expect(hasUnsentTyping()).toBe(false);
  });
  it("holds the update when the draft could not be kept in session storage (cross-exam round 59)", async () => {
    const { hasUnsentTyping } = await import("@/lib/ui/unsentTyping");
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    try {
      stub({});
      render(<PlaybookDraft dealType="" onSaved={() => {}} />);
      await screen.findByText(/A draft reads 6 won and 2 lost deals, 8 calls/);
      fireEvent.click(draftButton());
      await screen.findByLabelText("Drafted element 1 name");
      await vi.waitFor(() => expect(hasUnsentTyping()).toBe(true));
    } finally {
      set.mockRestore();
    }
  });
});
