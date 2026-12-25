// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, waitFor, cleanup, within, fireEvent } from "@testing-library/react";

/**
 * Audit 2026-12-15: a failed Macro Mode switch flipped back with no word, so a rep saw a switch that would not move.
 * It now says it could not change, where the rep tapped.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: true, loaded: true }),
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: () => null }));

import SalesCoachHome from "../page";

// postThrows: the switch's write gets no answer. after: what the setting reads as once the write was tried ("fail" = the
// read fails too). Batch I, 2026-12-24.
function stubFetch(macroEnabled: boolean, opts: { postThrows?: boolean; after?: boolean | "fail"; postAnswer?: () => Response } = {}) {
  let tried = false;
  // jsdom ships no matchMedia; a nested PWA banner probes it on mount.
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/coach/sales-session") && init?.method === "POST") {
        // The session was made, but the answer was cut off on the way back (supervisor round 27).
        return new Response('{"session": {"id"', { status: 201 });
      }
      if (url.includes("/macro-mode") && init?.method === "POST") {
        tried = true;
        if (opts.postThrows) throw new TypeError("Failed to fetch");
        if (opts.postAnswer) return opts.postAnswer();
        return { ok: false, status: 500, json: async () => ({}) };
      }
      if (url.includes("/macro-mode")) {
        if (tried && opts.after === "fail") throw new TypeError("Failed to fetch");
        const enabled = tried && typeof opts.after === "boolean" ? opts.after : macroEnabled;
        return { ok: true, json: async () => ({ enabled }) };
      }
      // Macro home is now the swipeable pager; page 0 (DoorScreen) fetches the day target.
      if (url.includes("day-target"))
        return {
          ok: true,
          json: async () => ({
            localDate: "2026-09-10",
            repName: "Rep",
            target: { doorsTarget: 80, presentationsTarget: 18, soldTarget: 2, usedStarter: true, salesGoal: 2, closeRatio: null, contactRatio: null, saleValueCents: null },
            today: { doors: 3, presentations: 2, sold: 1 },
          }),
        };
      if (url.includes("/door-log")) return { ok: true, json: async () => ({ doorsKnocked: 3, presentations: 2, sold: 1 }) };
      if (url.includes("/dashboard"))
        return {
          ok: true,
          json: async () => ({
            stats: {
              sessionsTotal: 66,
              sessionsThisWeek: 0,
              activeCount: 0,
              awaitingReview: 0,
              reviewedCount: 0,
              cuesTotal: 0,
              reviewsGenerated: 0,
              recentGrowth: [],
            },
          }),
        };
      if (url.includes("/identity")) return { ok: true, json: async () => ({ fullName: "Rep" }) };
      return { ok: true, json: async () => ({}) };
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Sales Coach home — a failed Macro Mode switch", () => {
  it("leaving Macro Mode fails: the rep is told, and Macro Mode stays on", async () => {
    stubFetch(true);
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    await waitFor(() => expect(m.getAllByText(/Couldn't turn Macro Mode off/).length).toBeGreaterThan(0));
    expect(m.getByRole("button", { name: /Exit Macro Mode/ })).toBeTruthy();
  });

  // Cross-exam round 28: a refusal with a sentence is said in the route's words, so a signed-out rep is not told to try again.
  it("a signed-out refusal says the sign-in has ended", async () => {
    stubFetch(true, { postAnswer: () => new Response(JSON.stringify({ error: "Not authenticated." }), { status: 401 }) });
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    await waitFor(() => expect(m.getAllByText("Your sign-in has ended. Sign in again.").length).toBeGreaterThan(0));
    expect(m.queryByText(/Couldn't turn Macro Mode off/)).toBeNull();
  });
});

describe("Sales Coach home — a Macro Mode switch with no answer (batch I)", () => {
  it("the switch landed: it shows the server's setting and says nothing failed", async () => {
    stubFetch(true, { postThrows: true, after: false });
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    await waitFor(() => expect(m.queryByRole("button", { name: /Exit Macro Mode/ })).toBeNull());
    expect(m.queryByText(/Couldn't turn Macro Mode/)).toBeNull();
    expect(m.queryByText(/didn't change/)).toBeNull();
  });
  it("the setting cannot be read either: it says it may or may not have changed, never that it didn't", async () => {
    stubFetch(true, { postThrows: true, after: "fail" });
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    await waitFor(() => expect(m.getAllByText(/may or may not be off/).length).toBeGreaterThan(0));
    expect(m.queryByText(/didn't change/)).toBeNull();
  });
});

// Supervisor round 27: "Reload the page to check" cleared what the rep had typed on this home. The line now offers
// Check again, which reads the setting in place.
describe("Sales Coach home — Check again after no answer", () => {
  it("reads the setting in place, shows it, and clears the line, without a reload", async () => {
    const opts: { postThrows: boolean; after: boolean | "fail" } = { postThrows: true, after: "fail" };
    stubFetch(true, opts);
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    await waitFor(() => expect(m.getAllByText(/may or may not be off/).length).toBeGreaterThan(0));
    expect(m.queryByText(/Reload the page/)).toBeNull();
    // Leaving flips the home back to the normal layout, so the offer is on the Macro Mode card.
    expect(m.getAllByRole("button", { name: "Check again" }).length).toBe(1);
    opts.after = false;
    fireEvent.click(m.getAllByRole("button", { name: "Check again" })[0]!);
    await waitFor(() => expect(m.queryByText(/may or may not be off/)).toBeNull());
    expect(m.queryByRole("button", { name: /Exit Macro Mode/ })).toBeNull();
  });

  it("turning it on with no answer offers Check again on the line beside Exit Macro Mode", async () => {
    stubFetch(false, { postThrows: true, after: "fail" });
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("switch", { name: "Toggle Macro Mode" }));
    await waitFor(() => expect(m.getAllByText(/may or may not be on/).length).toBeGreaterThan(0));
    const exit = m.getByRole("button", { name: /Exit Macro Mode/ });
    const line = exit.parentElement!.querySelector('[role="alert"]') as HTMLElement;
    expect(within(line).getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("a second failed read says it is still unknown and keeps Check again", async () => {
    stubFetch(true, { postThrows: true, after: "fail" });
    const { container } = render(<SalesCoachHome />);
    const m = within(container.querySelector('[class~="md:hidden"]') as HTMLElement);
    fireEvent.click(await m.findByRole("button", { name: /Exit Macro Mode/ }));
    fireEvent.click((await m.findAllByRole("button", { name: "Check again" }))[0]!);
    await waitFor(() => expect(m.getAllByText(/Still no answer from the server/).length).toBeGreaterThan(0));
    expect(m.getAllByRole("button", { name: "Check again" }).length).toBeGreaterThan(0);
  });
});

describe("Sales Coach home — a started session whose answer was cut off", () => {
  it("says the session started and to check the sessions, never a raw error", async () => {
    stubFetch(false);
    render(<SalesCoachHome />);
    // The phone home opens the start form behind "Start Next Pitch Session".
    const open = await waitFor(() => {
      const b = Array.from(document.querySelectorAll("button")).find((x) => /Start Next Pitch Session/.test(x.textContent ?? ""));
      expect(b).toBeTruthy();
      return b!;
    });
    fireEvent.click(open);
    const buttons = await waitFor(() => {
      const b = Array.from(document.querySelectorAll("button")).filter((x) => /Start session/.test(x.textContent ?? "") && !(x as HTMLButtonElement).disabled);
      expect(b.length).toBeGreaterThan(0);
      return b;
    });
    fireEvent.click(buttons[0]!);
    await waitFor(() => expect(document.body.textContent).toMatch(/The session started, but the answer was cut off\. Check your sessions/));
    expect(document.body.textContent).not.toMatch(/Cannot read|undefined/);
  });
});
