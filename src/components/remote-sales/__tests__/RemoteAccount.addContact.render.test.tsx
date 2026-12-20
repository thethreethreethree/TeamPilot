// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { RemoteAccount } from "../RemoteAccount";

/** Add a contact on the account page: picking someone not on it moves them here; a refused move says why (review 2026-12-20). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const account = { account: { id: "a1", name: "Acme" }, deals: [], contacts: [], timeline: [], calls: [], timelineTotal: 0 };

function serve(moveOk: boolean, posts: Array<{ url: string; body: unknown }>) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(moveOk ? { ok: true } : { error: "You can't move that contact." }), { status: moveOk ? 200 : 403 });
    }
    if (url.startsWith("/api/coach/remote/contacts?")) return new Response(JSON.stringify({ contacts: [{ id: "c9", name: "Dana Lee", title: "CFO" }] }));
    return new Response(JSON.stringify(account));
  }));
}

describe("RemoteAccount · Add a contact", () => {
  it("picking a contact from elsewhere adds them to this account", async () => {
    const posts: Array<{ url: string; body: unknown }> = [];
    serve(true, posts);
    render(<RemoteAccount id="a1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Add a contact/ }));
    fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Dana" } });
    const pick = await screen.findByRole("button", { name: /Dana Lee · CFO — Add to this account/ });
    expect(screen.queryByText(/already here/)).toBeNull();
    fireEvent.click(pick);
    await waitFor(() => expect(posts).toEqual([{ url: "/api/coach/remote/contacts/c9", body: { kind: "account", value: "a1" } }]));
  });
  it("a refused move says why", async () => {
    serve(false, []);
    render(<RemoteAccount id="a1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Add a contact/ }));
    fireEvent.change(screen.getByLabelText("Contact name"), { target: { value: "Dana" } });
    fireEvent.click(await screen.findByRole("button", { name: /Dana Lee · CFO/ }));
    expect(await screen.findByText("You can't move that contact.")).toBeTruthy();
  });
});
