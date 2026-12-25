// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within, fireEvent } from "@testing-library/react";
import { RemoteAccount } from "../RemoteAccount";

/** One account (revenue Phase 1): totals, a timeline that links where each item lives, and a not-found that says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteAccount", () => {
  it("shows totals and a timeline whose items open the call or the deal", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      account: { id: "a1", name: "Acme" },
      deals: [{ id: "d1", name: "Renewal", status: "open", stage_label: "Demo", amount: 1200, close_date: null, last_call_at: null, next_call_date: null }],
      contacts: [{ id: "c1", name: "Dana", title: "VP Sales", rank: "vp" }],
      timeline: [
        { kind: "call", at: "2026-11-20T10:00:00Z", sessionId: "s1", label: "Discovery", channel: "phone", dealId: "d1" },
        { kind: "deal", at: "2026-11-19T10:00:00Z", dealId: "d1", what: "stage", value: { status: "open", label: "Demo" } },
      ],
    }))));
    render(<RemoteAccount id="a1" />);
    expect(await screen.findByText("Acme")).toBeTruthy();
    expect(screen.getByText(/Phone call · Discovery · Renewal/).closest("a")!.getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
    expect(screen.getByText(/Renewal: stage Open · Demo/).closest("a")!.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
    expect(screen.getByText("VP")).toBeTruthy();
  });
  it("C-ACCT-21: the account has a shared Notes section that reads and writes notes on the account", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [{ id: 1, body: "Renewal talks start in March", by: "u2", byName: "Dana Lead", at: "2026-12-12T09:00:00Z", mine: false }] }));
      return new Response(JSON.stringify({ account: { id: "a1", name: "Acme" }, deals: [], contacts: [], timeline: [] }));
    }));
    render(<RemoteAccount id="a1" />);
    const notes = await screen.findByRole("region", { name: "Notes" });
    expect(await within(notes).findByText("Renewal talks start in March")).toBeTruthy();
    expect(calls).toContain("/api/coach/remote/notes?subject=account&id=a1");
  });
  it("an account the person can't open says so, without confirming it exists", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Account not found." }), { status: 404 })));
    render(<RemoteAccount id="zz" />);
    expect(await screen.findByText(/doesn.t exist or isn.t one you can open/)).toBeTruthy();
  });
});

describe("RemoteAccount — on-demand agents (residual engage-e9)", () => {
  it("the account's Ask box offers the team's on-demand agents and runs one on the account's calls", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (url.includes("on-demand-agents") && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return new Response(JSON.stringify({ answer: "Two risks were raised.", citations: [] }));
      }
      if (url.includes("on-demand-agents")) return new Response(JSON.stringify({ agents: [{ id: "g1", name: "Risks raised", instruction: "List every risk." }] }));
      return new Response(JSON.stringify({
        account: { id: "a1", name: "Acme" },
        deals: [],
        contacts: [],
        timeline: [{ kind: "call", at: "2026-11-20T10:00:00Z", sessionId: "s1", label: "Discovery", channel: "phone", dealId: null }],
      }));
    }));
    const { fireEvent } = await import("@testing-library/react");
    render(<RemoteAccount id="a1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Risks raised" }));
    expect(await screen.findByText(/Two risks were raised/)).toBeTruthy();
    expect(posts).toEqual([{ run: "g1", sessionIds: ["s1"] }]);
  });
});

describe("RemoteAccount — timeline by person and date (C-ACCT-17)", () => {
  it("a person keeps only the calls they were on and says why the rest is hidden; dates narrow by day", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      account: { id: "a1", name: "Acme" },
      deals: [{ id: "d1", name: "Renewal", status: "open", stage_label: "Demo", amount: 1200, close_date: null, last_call_at: null, next_call_date: null }],
      contacts: [{ id: "c1", name: "Dana", title: "VP Sales", rank: "vp" }, { id: "c2", name: "Lee", title: null, rank: "individual" }],
      timeline: [
        { kind: "call", at: "2026-11-20T12:00:00Z", sessionId: "s1", label: "Discovery", channel: "phone", dealId: "d1", contactIds: ["c1"] },
        { kind: "call", at: "2026-11-10T12:00:00Z", sessionId: "s2", label: "Pricing", channel: "phone", dealId: "d1", contactIds: [] },
        { kind: "deal", at: "2026-11-19T12:00:00Z", dealId: "d1", what: "stage", value: { status: "open", label: "Demo" } },
      ],
    }))));
    render(<RemoteAccount id="a1" />);
    await screen.findByText("Acme");
    const { fireEvent } = await import("@testing-library/react");
    const who = screen.getByLabelText("Which person") as HTMLSelectElement;
    expect([...who.options].map((o) => o.text)).toEqual(["Everyone", "Dana"]); // Lee was on no call
    fireEvent.change(who, { target: { value: "c1" } });
    expect(screen.getByText(/Discovery/)).toBeTruthy();
    expect(screen.queryByText(/Pricing/)).toBeNull();
    expect(screen.queryByText(/stage Open/)).toBeNull();
    expect(screen.getByText(/not tied to one person/)).toBeTruthy();
    fireEvent.change(who, { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-11-15" } });
    expect(screen.queryByText(/Pricing/)).toBeNull();
    expect(screen.getByText(/stage Open/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-11-19" } });
    expect(screen.queryByText(/Discovery/)).toBeNull();
    expect(screen.getByText(/stage Open/)).toBeTruthy();
  });
});

describe("RemoteAccount — contact preference (0465)", () => {
  it("a contact whose opt-out could not be checked says so; a checked one stays quiet; an opted-out one is flagged", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      account: { id: "a1", name: "Acme" },
      deals: [],
      contacts: [
        { id: "c1", name: "Dana", title: null, rank: "vp", doNotContact: null },
        { id: "c2", name: "Lee", title: null, rank: "individual", doNotContact: false },
        { id: "c3", name: "Sam", title: null, rank: "individual", doNotContact: true },
      ],
      timeline: [],
    }))));
    render(<RemoteAccount id="a1" />);
    const contacts = await screen.findByRole("region", { name: "Contacts" });
    const row = (name: string) => within(contacts).getByText(name).closest("li")!;
    expect(within(row("Dana")).getByText(/couldn.t check contact preference/)).toBeTruthy();
    expect(within(row("Lee")).queryByText(/couldn.t check|Do not contact/)).toBeNull();
    expect(within(row("Sam")).getByText("Do not contact")).toBeTruthy();
  });
});

describe("RemoteAccount — Try again (2026-12-24)", () => {
  it("a failed first read offers Try again, which shows the account", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!String(url).includes("/api/coach/remote/accounts/a1")) return new Response(JSON.stringify({}));
      reads += 1;
      return reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ account: { id: "a1", name: "Acme" }, deals: [], contacts: [], timeline: [] }));
    }));
    render(<RemoteAccount id="a1" />);
    await screen.findByText(/Couldn.t load this account/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Acme")).toBeTruthy();
    expect(screen.queryByText(/The last refresh did not finish/)).toBeNull();
  });
  it("a rename whose reload fails keeps the account shown and says it may be out of date", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      if (!String(url).includes("/api/coach/remote/accounts/a1")) return new Response(JSON.stringify({}));
      reads += 1;
      return reads === 1 ? new Response(JSON.stringify({ account: { id: "a1", name: "Acme" }, deals: [], contacts: [], timeline: [] })) : new Response("{}", { status: 500 });
    }));
    render(<RemoteAccount id="a1" />);
    await screen.findByText("Acme");
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Account name"), { target: { value: "Acme Corp" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/The last refresh did not finish/)).toBeTruthy();
    expect(screen.queryByText(/^Couldn.t load this account\.$/)).toBeNull();
    expect(screen.getByRole("button", { name: "Rename" })).toBeTruthy();
  });
});
