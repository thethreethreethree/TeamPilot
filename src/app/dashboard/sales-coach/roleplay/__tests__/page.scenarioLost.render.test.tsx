// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { freedRunLine, heldRunLine } from "@/lib/http/usePaidRunHold";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "../page";
Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;

/**
 * Sweep 2026-12-26: a practice scenario for a skill (?focus) is a paid AI run, asked for on open and by "New scenario",
 * never saved. A lost answer dropped it and "New scenario" was free again at once, so a press paid again while the first
 * was still being written. Now a lost or busy answer holds "New scenario" for that skill with a role="status" line (the
 * plain skill stays, so practice works meanwhile), then frees it with one role="alert" sentence.
 */
const WHAT = "The scenario";
const OFF = "asking for a new one stays off";
const FOCUS = "Handle the price objection";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const esc = (s: string) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});
function serve(post: () => Promise<Response>) {
  const paid: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    if (String(u).endsWith("/practice-scenario") && init?.method === "POST") {
      paid.push(JSON.parse(String(init.body)));
      return post();
    }
    return json({});
  }));
  return paid;
}
const open = () => {
  window.history.replaceState(null, "", `/dashboard/sales-coach/roleplay?focus=${encodeURIComponent(FOCUS)}`);
  return render(<RoleplayPage />);
};
const newScenario = () => screen.getByRole("button", { name: /New scenario/ }) as HTMLButtonElement;

describe("Practice scenario whose answer was lost", () => {
  it("no answer holds New scenario with a status line, sends nothing more, then frees it with one alert", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const paid = serve(async () => { throw new TypeError("Failed to fetch"); });
    open();
    const line = await screen.findByText(esc(heldRunLine({ busy: false }, WHAT, OFF)));
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent).toContain("You can practice with the skill as it is meanwhile.");
    expect(newScenario().disabled).toBe(true);
    fireEvent.click(newScenario());
    expect(paid).toHaveLength(1);
    expect(screen.getByText(FOCUS)).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(76_000); });
    expect((await screen.findByText(freedRunLine(WHAT))).getAttribute("role")).toBe("alert");
    expect(newScenario().disabled).toBe(false);
  });

  it("a 409 busy answer holds it too", async () => {
    const paid = serve(async () => json({ error: "This is still being worked on. Check again in a minute.", building: true }, 409));
    open();
    expect((await screen.findByText(esc(heldRunLine({ busy: true }, WHAT, OFF)))).getAttribute("role")).toBe("status");
    expect(newScenario().disabled).toBe(true);
    expect(paid).toHaveLength(1);
  });

  it("a scenario shows as before", async () => {
    serve(async () => json({ scenario: { title: "The burned homeowner", persona: "Guarded homeowner", situation: "Short on time." } }));
    open();
    expect(await screen.findByText("The burned homeowner")).toBeTruthy();
    expect(newScenario().disabled).toBe(false);
  });

  it("a lost New scenario keeps the scenario already shown", async () => {
    let n = 0;
    serve(async () => {
      n += 1;
      if (n === 1) return json({ scenario: { title: "The burned homeowner", persona: "Guarded homeowner", situation: "Short on time." } });
      throw new TypeError("Failed to fetch");
    });
    open();
    expect(await screen.findByText("The burned homeowner")).toBeTruthy();
    fireEvent.click(newScenario());
    expect((await screen.findByText(esc(heldRunLine({ busy: false }, WHAT, OFF)))).getAttribute("role")).toBe("status");
    expect(screen.getByText("The burned homeowner")).toBeTruthy();
  });

  it("the window is the route's own maxDuration", () => {
    const page = readFileSync("src/app/dashboard/sales-coach/roleplay/page.tsx", "utf8");
    const route = readFileSync("src/app/api/coach/sales-session/practice-scenario/route.ts", "utf8");
    expect(Number(page.match(/const SCENARIO_MAX_S = (\d+);/)?.[1])).toBe(Number(route.match(/export const maxDuration = (\d+);/)?.[1]));
  });
});
