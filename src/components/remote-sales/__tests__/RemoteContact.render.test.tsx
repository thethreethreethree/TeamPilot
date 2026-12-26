// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { RemoteContact } from "../RemoteContact";
import { resetDialerStatus } from "../DialPanel";

// The Call panel reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@telnyx/webrtc", () => ({
  TelnyxRTC: class {
    remoteElement: unknown = null;
    on() {
      return this;
    }
    async connect() {}
    async disconnect() {}
  },
}));

/** The contact page (C-ACCT-13): details, deals, timeline with links, notes; edits go as events; missing/failed said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const DATA = {
  contact: { id: "k1", name: "Dana", title: "VP Sales", rank: "vp", email: null, phone: null },
  account: { id: "a1", name: "Acme" },
  deals: [{ id: "d1", name: "Roof", status: "open", stage: "Demo", amount: 5000, closeDate: null, role: "champion" }],
  dealNames: { d1: "Roof", d2: "Gutters" },
  timeline: [
    { kind: "call", at: "2026-12-06T10:00:00Z", sessionId: "s1", label: "Dana", channel: "video" },
    { kind: "deal", at: "2026-12-04T00:00:00Z", dealId: "d2", role: "removed" },
    { kind: "change", at: "2026-12-01T00:00:00Z", what: "title" },
  ],
};

describe("RemoteContact", () => {
  it("calls cut from the 300-item timeline still show under Calls, and the page says the timeline is the newest (review 2026-12-20)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      return new Response(JSON.stringify({
        ...DATA,
        timeline: [{ kind: "change", at: "2026-12-01T00:00:00Z", what: "title" }],
        calls: [{ kind: "call", at: "2026-06-06T10:00:00Z", sessionId: "s-old", label: "Dana", channel: "phone" }],
        timelineTotal: 501,
        doNotContact: { flag: null, optedOut: false },
      }));
    }));
    render(<RemoteContact id="k1" />);
    expect(await screen.findByText(/Showing the newest 1 of 501/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Calls" }));
    expect(screen.getByRole("link", { name: /Phone call · Dana/ }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s-old");
  });
  it("a save with no answer says it may have gone through; a failed refresh after a saved change keeps the page (review 2026-12-20)", async () => {
    let mode: "drop" | "saveThenFail" = "drop";
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      if (init?.method === "POST") {
        if (mode === "drop") throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ ok: true }));
      }
      gets += 1;
      if (mode === "saveThenFail" && gets > 1) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ ...DATA, doNotContact: { flag: null, optedOut: false } }));
    }));
    render(<RemoteContact id="k1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit title" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "CRO" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
    expect(screen.getByLabelText("Title")).toBeTruthy(); // the edit stays open to try again
    mode = "saveThenFail";
    gets = 1;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Saved. Couldn.t refresh this page/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this contact/)).toBeNull();
    expect(screen.getByRole("heading", { name: /Dana/ })).toBeTruthy();
    expect(screen.queryByText(/refresh to see/i)).toBeNull();
    // Try again reads the page again; one that fails again says so, one that works clears the line.
    const retry = () => within(screen.getByText(/Saved. Couldn.t refresh this page/).closest("[role=alert]") as HTMLElement).getByRole("button", { name: "Try again" });
    fireEvent.click(retry());
    expect(await screen.findByText(/It still did not load/)).toBeTruthy();
    mode = "drop";
    fireEvent.click(retry());
    await waitFor(() => expect(screen.queryByText(/Saved. Couldn.t refresh this page/)).toBeNull());
  });
  it("0465: shows Do not contact from the verdict, says a flow opt-out, and turns the flag on or (managers) off", async () => {
    const posts: unknown[] = [];
    let dnc = { flag: null as null | { on: boolean; at: string }, optedOut: false as boolean | null };
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body)) as { value: boolean };
        posts.push(b);
        if (b.value === false) return new Response(JSON.stringify({ error: "Only a manager or admin can clear do-not-contact." }), { status: 403 });
        dnc = { flag: { on: true, at: "2026-12-12T00:00:00Z" }, optedOut: true };
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ ...DATA, doNotContact: dnc }));
    }));
    render(<RemoteContact id="k1" />);
    expect(await screen.findByText("Can be contacted")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark do not contact" }));
    expect(await screen.findByText("Do not contact")).toBeTruthy();
    expect(posts[0]).toEqual({ kind: "do_not_contact", value: true });
    fireEvent.click(screen.getByRole("button", { name: /Clear do-not-contact/ }));
    expect(await screen.findByText(/Only a manager or admin/)).toBeTruthy();
    cleanup();
    dnc = { flag: null, optedOut: true };
    render(<RemoteContact id="k1" />);
    expect(await screen.findByText("They opted out in a flow.")).toBeTruthy();
  });
  it("shows who they are, their deals, a linked timeline and the notes; an edit posts the field as an event", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify(DATA));
    }));
    render(<RemoteContact id="k1" />);
    expect(await screen.findByRole("heading", { name: /Dana/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Video call · Dana" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s1");
    expect(screen.getByRole("link", { name: "Taken off Gutters" }).getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d2");
    expect(screen.getByRole("link", { name: "Roof" }).getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=d1");
    expect(screen.getByText(/Champion · Open · Demo/)).toBeTruthy();
    expect(screen.getByText("Title changed")).toBeTruthy();
    expect(await screen.findByText("No notes yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit email" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dana@acme.co" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts).toEqual([{ kind: "email", value: "dana@acme.co" }]));
    fireEvent.click(screen.getByRole("button", { name: "Calls" }));
    expect(screen.queryByText("Title changed")).toBeNull();
  });
  it("a contact that can't be opened, and a failed read, are each said", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    render(<RemoteContact id="k1" />);
    expect(await screen.findByText(/isn.t one you can open/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<RemoteContact id="k1" />);
    expect(await screen.findByText(/Couldn.t load this contact/)).toBeTruthy();
  });
  it("C-AI-36: Ask about this person over the calls they were on; without calls, Ask reads their record alone (2026-12-26)", async () => {
    const asks: Array<Record<string, unknown>> = [];
    let data: unknown = DATA;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      if (String(u).startsWith("/api/coach/remote/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (String(u) === "/api/coach/remote/ask") {
        asks.push(JSON.parse(String(init!.body)));
        return new Response(JSON.stringify({ answer: "Dana cares about uptime.", citations: [], chatId: null }));
      }
      return new Response(JSON.stringify(data));
    }));
    render(<RemoteContact id="k1" />);
    fireEvent.click(await screen.findByRole("button", { name: "What does Dana care about most?" }));
    await waitFor(() => expect(asks).toHaveLength(1));
    // Gong builder 4: with the contact's record (their deals and what was logged with them).
    expect(asks[0]).toMatchObject({ question: "What does Dana care about most?", sessionIds: ["s1"], contactId: "k1" });
    expect(screen.getByText("Ask about Dana")).toBeTruthy();
    expect(screen.getByText(/and the contact's record/)).toBeTruthy();
    cleanup();
    data = { ...DATA, timeline: DATA.timeline.filter((i) => i.kind !== "call") };
    render(<RemoteContact id="k1" />);
    await screen.findByText("Timeline");
    expect(screen.queryByText(/and the contact's record/)).toBeNull();
    expect(screen.getByText(/No calls with Dana yet, so this reads their record only/)).toBeTruthy();
  });

  it("C-ACCT-12: Research before you reach out shows for a contact with fewer than 3 calls, reading only, never paying on open", async () => {
    const seen: Array<{ url: string; method: string }> = [];
    let data: unknown = DATA;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      seen.push({ url: String(u), method: init?.method ?? "GET" });
      if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
      if (String(u).startsWith("/api/coach/remote/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      if (String(u) === "/api/coach/remote/contacts/k1/research") return new Response(JSON.stringify({ title: "VP Sales", noTitle: false, rule: "Same job title words.", people: 4, calls: 6, record: { contact: "Contact: Dana.", contactLeftOut: false, account: null, accountLeftOut: false } }));
      return new Response(JSON.stringify(data));
    }));
    render(<RemoteContact id="k1" />);
    expect(await screen.findByRole("region", { name: "Research before you reach out" })).toBeTruthy();
    expect(await screen.findByText(/4 people match; 6 calls with them you can open/)).toBeTruthy();
    expect(seen.some((x) => x.method === "POST")).toBe(false);
    cleanup();
    const call = (n: number) => ({ kind: "call", at: `2026-12-0${n}T10:00:00Z`, sessionId: `s${n}`, label: "Dana", channel: "phone" });
    data = { ...DATA, timeline: [call(1), call(2), call(3)] };
    render(<RemoteContact id="k1" />);
    await screen.findByText("Timeline");
    expect(screen.queryByRole("region", { name: "Research before you reach out" })).toBeNull();
  });

  it("Call from EloState shows only when the contact may be contacted, and joins the one open deal", async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    const show = async (optedOut: boolean | null, deals = DATA.deals) => {
      cleanup();
      resetDialerStatus();
      posts.length = 0;
      vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push({ url: String(u), body: JSON.parse(String(init.body)) });
          if (String(u) === "/api/telephony/telnyx/call") return new Response(JSON.stringify({ sessionId: "s9", loginToken: "JWT", ticket: "T" }));
          return new Response("{}");
        }
        if (String(u).startsWith("/api/coach/remote/notes")) return new Response(JSON.stringify({ notes: [] }));
        if (String(u) === "/api/telephony/telnyx/call") return new Response(JSON.stringify({ enabled: true }));
        return new Response(JSON.stringify({ ...DATA, deals, contact: { ...DATA.contact, phone: "+15550002222" }, doNotContact: { flag: null, optedOut } }));
      }));
      render(<RemoteContact id="k1" />);
      expect(await screen.findByText("+15550002222")).toBeTruthy();
      await new Promise((r) => setTimeout(r, 20));
      return screen.queryByRole("button", { name: "Call from EloState" });
    };
    expect(await show(false)).toBeTruthy();
    expect(await show(true)).toBeNull();
    // A do-not-contact check that failed is not a yes.
    expect(await show(null)).toBeNull();
    fireEvent.click((await show(false))!);
    await waitFor(() => expect(posts.map((p) => p.url)).toContain("/api/coach/remote/prospects/d1"));
    expect(posts.find((p) => p.url.includes("/prospects/"))!.body).toEqual({ action: "link", sessionId: "s9" });
    // Two open deals: which one the call is about isn't known, so it joins none.
    const two = [...DATA.deals, { ...DATA.deals[0]!, id: "d3", name: "Siding" }];
    fireEvent.click((await show(false, two))!);
    await waitFor(() => expect(posts.map((p) => p.url)).toContain("/api/telephony/telnyx/call"));
    await new Promise((r) => setTimeout(r, 20));
    expect(posts.some((p) => p.url.includes("/prospects/"))).toBe(false);
  });
});
