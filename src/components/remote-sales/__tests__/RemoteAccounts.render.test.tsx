// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

/** The accounts list: near-duplicate names are suggested to a person (never merged); no suggestion when none collide. */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { RemoteAccounts } from "../RemoteAccounts";

const row = (id: string, name: string) => ({ id, name, openDeals: 1, openAmount: 0, wonDeals: 0, lostDeals: 0, lastCallAt: null, contacts: 0 });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RemoteAccounts", () => {
  it("names accounts that may be the same company", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Acme, Inc."), row("3", "Globex")], capped: false }))));
    render(<RemoteAccounts />);
    const box = await screen.findByLabelText("Possible duplicates");
    expect(box.textContent).toMatch(/Acme · Acme, Inc\./);
    expect(box.textContent).not.toMatch(/Globex/);
  });
  it("no box when no names collide", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("3", "Globex")], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Globex");
    expect(screen.queryByLabelText("Possible duplicates")).toBeNull();
  });
});

describe("RemoteAccounts — health (C-ACCT-06)", () => {
  const withHealth = (id: string, name: string, health: unknown) => ({ ...row(id, name), health });
  it("shows each account's verdict; an account with no assessed brief shows a dash; the filter narrows", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [
      withHealth("1", "Acme", { verdict: "at_risk", at: "2026-12-12T10:00:00Z" }),
      withHealth("2", "Globex", { verdict: "healthy", at: "2026-12-11T10:00:00Z" }),
      withHealth("3", "Initech", null),
    ], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    const table = screen.getByRole("table");
    const { within } = await import("@testing-library/react");
    expect(within(table).getByText("At risk")).toBeTruthy();
    expect(within(table).getByText("Healthy")).toBeTruthy();
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByLabelText("Health"), { target: { value: "none" } });
    expect(screen.queryByText("Acme")).toBeNull();
    expect(screen.getByText("Initech")).toBeTruthy();
  });
  it("a failed health read says so instead of showing every account unassessed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [withHealth("1", "Acme", null)], capped: false, healthFailed: true }))));
    render(<RemoteAccounts />);
    expect(await screen.findByText(/Couldn.t read account health just now/)).toBeTruthy();
  });
});

describe("RemoteAccounts — expansion openings (C-ACCT-09)", () => {
  const withHealth = (id: string, name: string, health: unknown) => ({ ...row(id, name), health });
  it("a chip with the count; the filter keeps only accounts with an opening; an unasked brief has none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [
      withHealth("1", "Acme", { verdict: "healthy", at: "2026-12-13T10:00:00Z", expansion: 2 }),
      withHealth("2", "Globex", { verdict: "watch", at: "2026-12-13T10:00:00Z", expansion: 0 }),
      withHealth("3", "Initech", { verdict: "watch", at: "2026-12-01T10:00:00Z", expansion: null }),
    ], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    const { within, fireEvent } = await import("@testing-library/react");
    const table = screen.getByRole("table");
    expect(within(table).getAllByText(/expansion$/)).toHaveLength(1);
    expect(within(table).getByText("▲ 2 expansion")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Expansion openings"));
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.queryByText("Globex")).toBeNull();
    expect(screen.queryByText("Initech")).toBeNull();
  });
});

describe("RemoteAccounts — churn risk (C-ACCT-07)", () => {
  const acc = (id: string, name: string, wonDeals: number, verdict: string) => ({ ...row(id, name), wonDeals, health: { verdict, at: "2026-12-13T10:00:00Z", expansion: 0 } });
  it("a customer at risk is flagged; a prospect at risk isn't; the filter keeps only flagged ones", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [acc("1", "Acme", 2, "at_risk"), acc("2", "Globex", 0, "at_risk"), acc("3", "Initech", 1, "watch")], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    const { within, fireEvent } = await import("@testing-library/react");
    expect(within(screen.getByRole("table")).getAllByText("Churn risk")).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("Customers at churn risk"));
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.queryByText("Globex")).toBeNull();
    expect(screen.queryByText("Initech")).toBeNull();
  });
});


describe("RemoteAccounts — start a deal (C-DASH-17)", () => {
  it("an account with no open deal links to a new deal with its company filled in; one with a deal doesn't", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [{ ...row("1", "Acme & Co"), openDeals: 0 }, row("2", "Globex")], capped: false }))));
    render(<RemoteAccounts />);
    const link = await screen.findByText("Start a deal");
    expect(link.getAttribute("href")).toBe("/dashboard/remote-sales/pipeline?new=1&org=Acme%20%26%20Co");
    expect(screen.getAllByText("Start a deal")).toHaveLength(1);
  });
});

describe("RemoteAccounts — ready for a deal (C-ENG-29)", () => {
  it("a chip carries the reasons; the filter keeps only those accounts", async () => {
    const h = (expansion: number) => ({ verdict: "healthy", at: "2026-12-13T10:00:00Z", expansion });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [
      { ...row("1", "Acme"), openDeals: 0, wonDeals: 1, health: h(2) },
      { ...row("2", "Globex"), openDeals: 1, health: h(2) },
      { ...row("3", "Initech"), openDeals: 0, health: h(0) },
    ], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    const { within, fireEvent } = await import("@testing-library/react");
    const chips = within(screen.getByRole("table")).getAllByText("Ready for a deal");
    expect(chips).toHaveLength(1);
    expect(chips[0]!.getAttribute("title")).toBe("2 openings to sell more in its brief · Bought before");
    fireEvent.click(screen.getByLabelText("Ready for a deal"));
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.queryByText("Globex")).toBeNull();
    expect(screen.queryByText("Initech")).toBeNull();
  });
});

describe("RemoteAccounts — disengaging (C-ACCT-10)", () => {
  it("a flagged account carries the badge with its reason; the filter keeps only flagged ones", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [{ ...row("1", "Acme"), disengaging: { quietDays: 41, callsBefore: 3 } }, { ...row("2", "Globex"), disengaging: null }], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    const { within, fireEvent } = await import("@testing-library/react");
    const badges = within(screen.getByRole("table")).getAllByText("Disengaging");
    expect(badges).toHaveLength(1);
    expect(badges[0]!.getAttribute("title")).toBe("3 two-way calls 30 to 120 days ago; no call or reply in the last 41 days");
    fireEvent.click(screen.getByLabelText("Disengaging"));
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.queryByText("Globex")).toBeNull();
  });
});

describe("RemoteAccounts — work first (C-ACCT-14)", () => {
  it("Work first orders by the stated points and says why; Most recent keeps the server order", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [
      { ...row("1", "Calm Co"), openAmount: 900 },
      { ...row("2", "Risky Co"), wonDeals: 1, health: { verdict: "at_risk", at: "2026-12-12T10:00:00Z" } },
    ], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Calm Co");
    const names = () => screen.getAllByRole("link").map((l) => l.textContent).filter((t) => t === "Calm Co" || t === "Risky Co");
    expect(names()).toEqual(["Calm Co", "Risky Co"]);
    fireEvent.click(screen.getByRole("button", { name: "Work first" }));
    expect(names()).toEqual(["Risky Co", "Calm Co"]);
    expect(screen.getByText(/5 · Customer at risk · Open deals, health at risk/)).toBeTruthy();
  });
});

describe("RemoteAccounts — segments (C-ACCT-02)", () => {
  it("renewal due, churned and won value narrow the list", async () => {
    const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 150 * 86_400_000).toISOString().slice(0, 10);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [
      { ...row("1", "Soon Co"), renewalDueOn: soon, wonAmount: 60000, churned: false },
      { ...row("2", "Later Co"), renewalDueOn: later, wonAmount: 5000, churned: false },
      { ...row("3", "Gone Co"), openDeals: 0, renewalDueOn: null, wonAmount: 20000, churned: true },
    ], capped: false }))));
    render(<RemoteAccounts />);
    await screen.findByText("Soon Co");
    const shown = () => ["Soon Co", "Later Co", "Gone Co"].filter((n) => screen.queryByText(n));
    fireEvent.change(screen.getByLabelText("Renewal due"), { target: { value: "30" } });
    expect(shown()).toEqual(["Soon Co"]);
    fireEvent.change(screen.getByLabelText("Renewal due"), { target: { value: "180" } });
    expect(shown()).toEqual(["Soon Co", "Later Co"]);
    fireEvent.change(screen.getByLabelText("Renewal due"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Won value"), { target: { value: "10000" } });
    expect(shown()).toEqual(["Soon Co", "Gone Co"]);
    fireEvent.click(screen.getByLabelText("Churned"));
    expect(shown()).toEqual(["Gone Co"]);
  });
});

describe("RemoteAccounts — saving a tab when the connection drops (2026-12-15)", () => {
  it("a tab save with no answer says it may have gone through, instead of doing nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false, views: [] }));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Tab name"), { target: { value: "Hot" } });
    fireEvent.click(screen.getByRole("button", { name: "Save tab" }));
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
  });
  it("a double click on Save tab saves it once (audit 2026-12-15)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let posts = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts += 1;
        await gate;
        return new Response(JSON.stringify({ ok: true, views: [] }));
      }
      return new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false, views: [] }));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Tab name"), { target: { value: "Hot" } });
    const save = screen.getByRole("button", { name: "Save tab" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(posts).toBe(1);
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(posts).toBe(1);
  });
});

describe("RemoteAccounts — review 2026-12-15", () => {
  it("with health unread, a health filter says it can't be applied instead of 'No account matches'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false, healthFailed: true }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByLabelText("Health"), { target: { value: "at_risk" } });
    expect(await screen.findByText(/so the health filters can.t be applied/)).toBeTruthy();
    expect(screen.queryByText("No account matches these filters.")).toBeNull();
  });
  it("with health unread, a health filter that would keep rows still says it can't be applied (Accounts review 2026-12-21)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [row("1", "Acme"), row("2", "Globex")], capped: false, healthFailed: true }))));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    // "Not assessed" matched every account when nothing could be assessed.
    fireEvent.change(screen.getByLabelText("Health"), { target: { value: "none" } });
    expect(await screen.findByText(/so the health filters can.t be applied/)).toBeTruthy();
    expect(screen.queryByText("Acme")).toBeNull();
    fireEvent.change(screen.getByLabelText("Health"), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText("Ready for a deal"));
    expect(await screen.findByText(/so the health filters can.t be applied/)).toBeTruthy();
  });

  it("Ask covers the searched accounts, not every account", async () => {
    const asks: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("ask-accounts")) {
        asks.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ answer: "Fine.", citations: [], accounts: 1 }));
      }
      const q = new URL(String(url), "http://x").searchParams.get("q");
      const all = [row("11111111-1111-4111-8111-111111111111", "Acme"), row("22222222-2222-4222-8222-222222222222", "Globex")];
      return new Response(JSON.stringify({ accounts: q ? all.filter((a) => a.name.toLowerCase().includes(q.toLowerCase())) : all, capped: false }));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Globex");
    fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: "acme" } });
    await screen.findByPlaceholderText(/Ask about the 1 filtered account/, {}, { timeout: 3000 });
    fireEvent.change(screen.getByLabelText("Question about these accounts"), { target: { value: "Which ones are going quiet?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/ }));
    await screen.findByText("Fine.");
    expect(asks[0]!.ids).toEqual(["11111111-1111-4111-8111-111111111111"]);
  });
});

describe("RemoteAccounts — a reload that fails (2026-12-24)", () => {
  it("a search that fails keeps the accounts shown with a notice, and Try again reads again", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!String(url).includes("/api/coach/remote/accounts?scope=")) return new Response(JSON.stringify({}));
      reads += 1;
      return reads === 2 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false }));
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "glo" } });
    const notice = (await screen.findByText(/The last refresh did not finish/)).closest("[role=alert]") as HTMLElement;
    expect(screen.getByText("Acme")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load accounts/)).toBeNull();
    fireEvent.click(within(notice).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(reads).toBe(3));
    await vi.waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
    expect(screen.getByText("Acme")).toBeTruthy();
  });
  it("the notice stays up while Try again runs, says Trying…, and says it still did not load when it fails again", async () => {
    let reads = 0;
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!String(url).includes("/api/coach/remote/accounts?scope=")) return new Response(JSON.stringify({}));
      reads += 1;
      if (reads === 1) return new Response(JSON.stringify({ accounts: [row("1", "Acme")], capped: false }));
      if (reads === 3) await new Promise<void>((r) => { release = r; });
      return new Response("{}", { status: 500 });
    }));
    render(<RemoteAccounts />);
    await screen.findByText("Acme");
    fireEvent.change(screen.getByPlaceholderText("Search accounts"), { target: { value: "glo" } });
    const notice = (await screen.findByText(/The last refresh did not finish/)).closest("[role=alert]") as HTMLElement;
    fireEvent.click(within(notice).getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(release).not.toBeNull());
    expect(notice.isConnected).toBe(true);
    expect(within(notice).getByRole("button", { name: "Trying…" })).toBeTruthy();
    release!();
    await vi.waitFor(() => expect(notice.textContent).toContain("It still did not load."));
    expect(screen.getByText("Acme")).toBeTruthy();
  });
});
