// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { AccountContactFlow } from "../AccountContactFlow";

/**
 * C-ENG-25 (2026-12-26): putting an account's person into a flow from the account page. Pinned: the flows load on open;
 * one open deal is named, two are a choice; Add sends the picked flow, deal and person; each answer says what happened —
 * added, the route's own refusal, or no answer (pressing again is safe, the route refuses a second time); a failed flows
 * read offers Try again, which only reads; no flows links to Engage.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FLOWS = { flows: [{ id: "f1", name: "Renewal touch" }, { id: "f2", name: "New logo" }] };
type Call = { url: string; body: unknown };
function stub(post: (body: unknown) => Response | Promise<Response>, flows: () => Response = () => new Response(JSON.stringify(FLOWS))) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === "/api/coach/remote/engage/flows") return flows();
    return post(init?.body ? JSON.parse(String(init.body)) : null);
  }));
  return calls;
}
const DEALS = [{ id: "d1", name: "Renewal 2027" }, { id: "d3", name: "Expansion" }];

describe("AccountContactFlow", () => {
  it("adds the person to the picked flow on the picked deal and says where their steps are", async () => {
    const calls = stub(() => new Response(JSON.stringify({ id: "e1" })));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={DEALS} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    const flow = await screen.findByRole("combobox", { name: "Flow for Ann" });
    await waitFor(() => expect(screen.getByRole("option", { name: "New logo" })).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for Ann" }), { target: { value: "d3" } });
    fireEvent.change(flow, { target: { value: "f2" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("status")).textContent).toBe("Added to “New logo” on Expansion. Their steps are on Engage → Today for the deal's rep; if that isn't you, look under Team.");
    expect(calls.find((c) => c.url === "/api/coach/remote/engage/enrolments")!.body).toEqual({ action: "enrol", flowId: "f2", prospectId: "d3", contactId: "c1" });
    expect((screen.getByRole("combobox", { name: "Flow for Ann" }) as HTMLSelectElement).value).toBe("");
  });
  it("one open deal is named, not offered as a choice, and Add waits for a flow", async () => {
    stub(() => new Response("{}"));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    expect(screen.getByText("On Renewal 2027")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Deal for Ann" })).toBeNull();
    await screen.findByRole("option", { name: "Renewal touch" });
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("shows the route's own refusal", async () => {
    stub(() => new Response(JSON.stringify({ error: "This person is already in that flow." }), { status: 409 }));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    await screen.findByRole("option", { name: "Renewal touch" });
    fireEvent.change(screen.getByRole("combobox", { name: "Flow for Ann" }), { target: { value: "f1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This person is already in that flow.");
  });
  it("no answer says they may have been added and that pressing again is safe", async () => {
    stub(() => { throw new TypeError("network"); });
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    await screen.findByRole("option", { name: "Renewal touch" });
    fireEvent.change(screen.getByRole("combobox", { name: "Flow for Ann" }), { target: { value: "f1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The server did not answer, so they may have been added. Pressing Add again is safe: it says so if they are already in that flow.");
    expect((screen.getByRole("combobox", { name: "Flow for Ann" }) as HTMLSelectElement).value).toBe("f1");
  });
  it("a failed flows read offers Try again, which reads the flows again and posts nothing", async () => {
    let n = 0;
    const calls = stub(() => new Response("{}"), () => (++n === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(FLOWS))));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load your flows.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("option", { name: "Renewal touch" });
    expect(calls.every((c) => c.url === "/api/coach/remote/engage/flows")).toBe(true);
  });
  it("a flows answer without a list is a failed read, not an endless Loading", async () => {
    stub(() => new Response("{}"), () => new Response("{}"));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load your flows.");
  });
  it("a reload that drops the picked deal adds on a deal they are still on, never the dropped one", async () => {
    const calls = stub(() => new Response(JSON.stringify({ id: "e1" })));
    const { rerender } = render(<AccountContactFlow contactId="c1" contactName="Ann" deals={DEALS} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    await screen.findByRole("option", { name: "Renewal touch" });
    fireEvent.change(screen.getByRole("combobox", { name: "Deal for Ann" }), { target: { value: "d3" } });
    rerender(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Flow for Ann" }), { target: { value: "f1" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByRole("status");
    expect(calls.find((c) => c.url === "/api/coach/remote/engage/enrolments")!.body).toMatchObject({ prospectId: "d1" });
  });
  it("with no flows it links to Engage to make one", async () => {
    stub(() => new Response("{}"), () => new Response(JSON.stringify({ flows: [] })));
    render(<AccountContactFlow contactId="c1" contactName="Ann" deals={[DEALS[0]!]} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to a flow" }));
    expect((await screen.findByRole("link", { name: "Make one on Engage" })).getAttribute("href")).toBe("/dashboard/remote-sales/engage");
  });
});
