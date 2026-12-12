// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RemoteContact } from "../RemoteContact";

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
});
