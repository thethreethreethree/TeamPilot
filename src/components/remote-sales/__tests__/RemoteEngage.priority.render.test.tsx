// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/** Engage Today, "Most important first" (C-ENG-11): the rule is said, the order changes, each step says why; "By due
 *  time" puts it back. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
// The Call panel on call steps reads the app router, which every real page has.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const item = (id: string, deal: string, o: Record<string, unknown>) => ({
  enrolmentId: id, flowName: "After the call", prospectId: `p-${id}`, dealName: deal, contactName: "Dana", contactTitle: null, contactEmail: null, contactPhone: null,
  state: "active", stepIndex: 0, stepCount: 1, step: { kind: "task", delay: { amount: 0, unit: "business_days" }, title: `Step for ${deal}`, subject: `Step for ${deal}`, text: "" },
  overdue: true, ...o,
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage — most important first", () => {
  it("orders by reply, then amount; says why; back by due time", async () => {
    const items = [
      item("e1", "Oldest", { dueAt: ago(4) }),
      item("e2", "Big", { dueAt: ago(1), dealAmount: 40000 }),
      item("e3", "Replied", { dueAt: ago(0.5), dealLastReplyAt: ago(1) }),
    ];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : String(u).includes("/api/team") ? { members: [] } : { flows: [], templates: [] }))));
    render(<RemoteEngage />);
    const order = () => screen.getAllByText(/^Step for /).map((n) => n.textContent);
    expect(await screen.findByText("Step for Oldest")).toBeTruthy();
    expect(order()).toEqual(["Step for Oldest", "Step for Big", "Step for Replied"]);
    fireEvent.click(screen.getByRole("button", { name: "Most important first" }));
    expect(order()).toEqual(["Step for Replied", "Step for Big", "Step for Oldest"]);
    expect(screen.getByText(/customer replied in the last 7 days come first, then the biggest deals/)).toBeTruthy();
    const why = screen.getAllByLabelText("Why it's here");
    expect(within(why[0]!).getByText("They replied 1 day ago")).toBeTruthy();
    expect(within(why[1]!).getByText(/^Deal 40/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "By due time" }));
    expect(order()).toEqual(["Step for Oldest", "Step for Big", "Step for Replied"]);
    expect(screen.queryByLabelText("Why it's here")).toBeNull();
  });
});

describe("Engage — by deal (C-ENG-10)", () => {
  it("puts one deal's steps together under the deal, which opens it; the deal due soonest first", async () => {
    const items = [
      item("e1", "Acme", { dueAt: ago(1), prospectId: "pa" }),
      item("e2", "Bolt", { dueAt: ago(3), prospectId: "pb" }),
      { ...item("e3", "Acme", { dueAt: ago(0.5), prospectId: "pa" }), step: { kind: "task", delay: { amount: 0, unit: "business_days" }, title: "Step for Acme again", subject: "Step for Acme again", text: "" } },
    ];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : String(u).includes("/api/team") ? { members: [] } : { flows: [], templates: [] }))));
    render(<RemoteEngage />);
    expect(await screen.findByText("Step for Bolt")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "By deal" }));
    const groups = screen.getAllByRole("region").filter((g) => g.getAttribute("aria-label") !== "Engage");
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Bolt", "Acme"]);
    expect(within(groups[1]!).getAllByText(/^Step for /).map((n) => n.textContent)).toEqual(["Step for Acme", "Step for Acme again"]);
    expect(within(groups[1]!).getAllByRole("link", { name: "Acme" })[0]!.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?p=pa"); // the header
    expect(within(groups[1]!).getByText(/2 steps/)).toBeTruthy();
  });
});

describe("Engage — by account (C-ENG-10)", () => {
  it("puts an account's steps together across its deals under the account, which opens it; deals with no account last", async () => {
    const items = [
      item("e1", "Acme renewal", { dueAt: ago(1), prospectId: "p1", accountId: "acc-a", accountName: "Acme Inc" }),
      item("e2", "Loose deal", { dueAt: ago(5), prospectId: "p2", accountId: null, accountName: null }),
      item("e3", "Acme upsell", { dueAt: ago(2), prospectId: "p3", accountId: "acc-a", accountName: "Acme Inc" }),
      item("e4", "Bolt", { dueAt: ago(0.5), prospectId: "p4", accountId: "acc-b", accountName: "Bolt Ltd" }),
    ];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/enrolments") ? { items, outcomes: [], viewerId: "me" } : String(u).includes("/api/team") ? { members: [] } : { flows: [], templates: [] }))));
    render(<RemoteEngage />);
    expect(await screen.findByText("Step for Bolt")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "By account" }));
    const groups = screen.getAllByRole("region").filter((g) => g.getAttribute("aria-label") !== "Engage");
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Acme Inc", "Bolt Ltd", "No account"]);
    expect(within(groups[0]!).getAllByText(/^Step for /).map((n) => n.textContent)).toEqual(["Step for Acme upsell", "Step for Acme renewal"]);
    expect(within(groups[0]!).getByRole("link", { name: "Acme Inc" }).getAttribute("href")).toBe("/dashboard/remote-sales/accounts/acc-a");
    expect(within(groups[2]!).getByText(/Deals with no account/)).toBeTruthy();
  });
});
