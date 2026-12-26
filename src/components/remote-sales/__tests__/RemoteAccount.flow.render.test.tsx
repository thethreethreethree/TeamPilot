// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { RemoteAccount } from "../RemoteAccount";

/**
 * C-ENG-25 (2026-12-26): the account page offers "Add to a flow" for someone on one of its deals (won and lost too,
 * named with their status, review round 54) who may be contacted, never for a do-not-contact person or one whose
 * preference couldn't be checked; a failed deals read says so; and the page says why the others have no button.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const deal = (id: string, name: string, status = "open") => ({ id, name, status, stage_label: null, amount: null, close_date: null, last_call_at: null, next_call_date: null });
function load(contacts: unknown[], deals = [deal("d1", "Renewal 2027")]) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ account: { id: "a1", name: "Acme" }, deals, contacts, timeline: [] }))));
  render(<RemoteAccount id="a1" />);
}
const c = (id: string, name: string, extra: object) => ({ id, name, title: null, rank: "individual", ...extra });

describe("RemoteAccount · Add to a flow (C-ENG-25)", () => {
  it("only the contactable people on a deal get the button", async () => {
    load([
      c("c1", "Ann", { doNotContact: false, dealIds: ["d1"] }),
      c("c2", "Bob", { doNotContact: true, dealIds: ["d1"] }),
      c("c3", "Cy", { doNotContact: null, dealIds: ["d1"] }),
      c("c4", "Dee", { doNotContact: false, dealIds: [] }),
      c("c5", "Eve", { doNotContact: false, dealIds: null }),
    ]);
    const list = (await screen.findByRole("region", { name: "Contacts" }));
    const row = (name: string) => within(list).getByRole("link", { name }).closest("li")!;
    expect(within(row("Ann")).getByRole("button", { name: "Add to a flow" })).toBeTruthy();
    for (const n of ["Bob", "Cy", "Dee", "Eve"]) expect(within(row(n)).queryByRole("button", { name: "Add to a flow" })).toBeNull();
    expect(within(row("Eve")).getByText("couldn't check their deals")).toBeTruthy();
    expect(within(list).getByText("To put someone else in a flow, add them to one of this account's deals first.")).toBeTruthy();
  });
  it("a person on only a won deal gets the button, with the deal's status named in the picker (review round 54)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/flows") ? { flows: [{ id: "f1", name: "Onboarding" }] } : { account: { id: "a1", name: "Acme" }, deals: [deal("d1", "Renewal 2027"), deal("d2", "First order", "won")], contacts: [c("c1", "Ann", { doNotContact: false, dealIds: ["d1", "d2"] }), c("c2", "Bob", { doNotContact: false, dealIds: ["d2"] })], timeline: [] }))));
    render(<RemoteAccount id="a1" />);
    const list = await screen.findByRole("region", { name: "Contacts" });
    const bob = within(list).getByRole("link", { name: "Bob" }).closest("li")!;
    within(bob).getByRole("button", { name: "Add to a flow" }).click();
    expect(await within(bob).findByText("On First order (won)")).toBeTruthy();
    const ann = within(list).getByRole("link", { name: "Ann" }).closest("li")!;
    within(ann).getByRole("button", { name: "Add to a flow" }).click();
    const pick = (await within(ann).findByLabelText("Deal for Ann")) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(["Renewal 2027", "First order (won)"]);
    expect(screen.queryByText(/open deal/)).toBeNull();
  });
  it("an account whose only deal is won asks to add the person to it, not to add a deal (review round 55)", async () => {
    load([c("c4", "Dee", { doNotContact: false, dealIds: [] })], [deal("d2", "First order", "won")]);
    expect(await screen.findByText("To put someone else in a flow, add them to one of this account's deals first.")).toBeTruthy();
    expect(screen.queryByText(/add a deal for this account/)).toBeNull();
  });
  it("with no deal at all the page says flows run on one", async () => {
    load([c("c4", "Dee", { doNotContact: false, dealIds: [] })], []);
    expect(await screen.findByText("Flows run on a deal: add a deal for this account to put its people in a flow.")).toBeTruthy();
  });
  it("says nothing about flows when everyone without a deal can't be contacted anyway", async () => {
    load([c("c2", "Bob", { doNotContact: true, dealIds: [] })]);
    await screen.findByRole("region", { name: "Contacts" });
    expect(screen.queryByText(/put someone else in a flow/)).toBeNull();
  });
});
