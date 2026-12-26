// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * The objection tracker's failure and in-progress states (pre-Zoom review 2026-12-01): a real retry after a failed load
 * (picking the period already chosen didn't reload), and a second "Read recent calls" while a run is still reading says
 * so — not "every call is read already".
 */
const role = vi.hoisted(() => ({ manager: true }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => role.manager }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { ObjectionTracker } from "../ObjectionTracker";

const ok = (body: unknown) => ({ ok: true, json: async () => body });
const EMPTY = { available: true, days: 90, calls: 1, callsRead: 0, callsUnusable: 0, types: [] };

beforeEach(() => {
  role.manager = true;
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

describe("ObjectionTracker", () => {
  it("a failed load offers Try again, which reloads", async () => {
    const f = vi.fn().mockResolvedValueOnce({ ok: false, json: async () => ({}) }).mockResolvedValue(ok(EMPTY));
    vi.stubGlobal("fetch", f);
    render(<ObjectionTracker />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/The one phone or video call in the last 90 days/)).toBeTruthy();
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("Read recent calls while a run is still reading: 'being read now', not 'read already'", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: { method?: string }) => (init?.method === "POST" ? ok({ queued: 0, remaining: 0, reading: 1 }) : ok(EMPTY))));
    render(<ObjectionTracker />);
    fireEvent.click(await screen.findByRole("button", { name: "Read recent calls" }));
    await waitFor(() => expect(screen.getByText(/1 recent call is being read now/)).toBeTruthy());
    expect(screen.queryByText(/read already/)).toBeNull();
  });

  it("a rep isn't promised automatic catch-up — a missed call is caught up when a manager reads recent calls", async () => {
    role.manager = false;
    vi.stubGlobal("fetch", vi.fn(async () => ok(EMPTY)));
    render(<ObjectionTracker />);
    expect(await screen.findByText(/caught up when a manager reads recent calls/)).toBeTruthy();
  });
});

describe("ObjectionTracker — struggle and handle-well cards (2026-12-13 revision)", () => {
  const type = (t: string, raised: number, handled: number) => ({ type: t, label: t, calls: raised, raised, handled, rate: handled / raised, examples: [] });
  const wire = { available: true, days: 30, calls: 9, callsRead: 9, callsUnusable: 0, types: [type("Price", 5, 1), type("Spouse", 4, 3), type("Trust", 5, 5)] };
  it("a rep sees what they struggle with and what they handle well, in their own words", async () => {
    role.manager = false;
    vi.stubGlobal("fetch", vi.fn(async () => ok(wire)));
    render(<ObjectionTracker />);
    const struggle = (await screen.findByText("You struggle with most")).parentElement!;
    expect(struggle.textContent).toContain("Price");
    expect(struggle.textContent).not.toContain("Trust");
    const well = screen.getByText("You handle well").parentElement!;
    expect(well.textContent).toContain("Trust");
    expect(well.textContent).toContain("100%");
    expect(well.textContent).not.toContain("Spouse"); // 75%: neither card
  });
  it("a manager reads it as the team's", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(wire)));
    render(<ObjectionTracker />);
    expect(await screen.findByText("The team struggles with most")).toBeTruthy();
    expect(screen.getByText("The team handles well")).toBeTruthy();
  });

  it("switching 90 to 30 days while 90 is still loading shows 30, even when the 90-day answer lands last (audit 2026-12-15)", async () => {
    let release90!: () => void;
    const slow = new Promise<void>((r) => (release90 = r));
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("days=90")) {
        await slow;
        return ok({ ...EMPTY, days: 90, calls: 9 });
      }
      return ok({ ...EMPTY, days: 30, calls: 3 });
    }));
    render(<ObjectionTracker />);
    fireEvent.click(await screen.findByRole("button", { name: "30 days" }));
    expect(await screen.findByText(/None of the 3 phone and video calls/)).toBeTruthy();
    release90();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/None of the 9 phone and video calls/)).toBeNull();
    expect(screen.getByText(/None of the 3 phone and video calls/)).toBeTruthy();
  });

  it("one call read with no objections says 1 call, not 1 calls (audit 2026-12-15)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ ...EMPTY, calls: 1, callsRead: 1 })));
    render(<ObjectionTracker />);
    expect(await screen.findByText("No objections on the 1 call read in the last 90 days.")).toBeTruthy();
  });

  it("one call not read yet reads as one call, not none of the 1 calls (audit 2026-12-15)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ ...EMPTY, calls: 1, callsRead: 0 })));
    render(<ObjectionTracker />);
    expect(await screen.findByText(/^The one phone or video call in the last 90 days hasn't been read for objections yet\./)).toBeTruthy();
  });
});

describe("ObjectionTracker — the specific objection (Coaching mode edits 2026-12-20)", () => {
  const said = (seq: number, handled: boolean, text: string | null, t: number | null = null) => ({ sessionId: "s1", seq, handled, text, t, label: "Acme" });
  const WIRE = {
    available: true, days: 90, calls: 2, callsRead: 2, callsUnusable: 0,
    types: [
      { type: "price", label: "Price", calls: 2, raised: 3, handled: 1, missed: 2, rate: 1 / 3, examples: [{ sessionId: "s1", seq: 4, t: 65, label: "Acme" }],
        said: [said(4, false, "It's too expensive for us", 65), said(9, true, "Is there a cheaper plan?"), said(12, false, null)] },
    ],
  };
  it("shows the handled and missed counts and the customer's own words; opened, each one handled or missed at its moment", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(WIRE)));
    render(<ObjectionTracker />);
    expect(await screen.findByText(/handled 1 · missed 2/)).toBeTruthy();
    const quick = screen.getByRole("list", { name: "What customers said: Price" });
    expect([...quick.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["\u201cIt's too expensive for us\u201d", "\u201cIs there a cheaper plan?\u201d"]);
    fireEvent.click(screen.getByRole("button", { name: /Price/ }));
    expect(screen.getByText("What customers said, latest first:")).toBeTruthy();
    expect(screen.getAllByText("Missed")).toHaveLength(2);
    expect(screen.getAllByText("Handled")).toHaveLength(1);
    expect(screen.getByText("The line couldn't be read.")).toBeTruthy();
    expect(screen.getAllByRole("link").some((a) => a.getAttribute("href") === "/dashboard/remote-sales/calls/s1?t=65")).toBe(true);
  });
  it("an older server without the words still shows the counts, missed worked out from raised and handled", async () => {
    const old = { ...WIRE, types: [{ ...WIRE.types[0]!, missed: undefined, said: undefined }] };
    vi.stubGlobal("fetch", vi.fn(async () => ok(old)));
    render(<ObjectionTracker />);
    expect(await screen.findByText(/handled 1 · missed 2/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "What customers said: Price" })).toBeNull();
  });
});
