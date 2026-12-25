// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { readFileSync } from "node:fs";

/**
 * Sweep 2026-12-26: Analyze pays for an AI reading that is never saved. A lost answer said "Couldn't reach the server."
 * and freed Analyze at once, so a second press paid again while the first was still being read. The page now holds
 * Analyze for that file until the run has had time to finish, then frees it with one sentence.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule/import",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/schedule/AssistantPanel", () => ({ AssistantPanel: () => null }));

import ImportPage from "../page";
import { PROPOSE_MAX_S } from "@/lib/schedule/proposeHold";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function serve(propose: () => Promise<Response>) {
  const calls = vi.fn(propose);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/upload/propose") ? calls() : new Response("{}", { status: 200 }))));
  return calls;
}
const analyze = () => screen.getByRole("button", { name: /Analyze/ }) as HTMLButtonElement;
function typeCsv(v = "NAME,AUG 16\nALICE,6-3") {
  fireEvent.change(screen.getByLabelText(/Schedule CSV/), { target: { value: v } });
}

describe("Schedule import: Analyze whose answer was lost", () => {
  it("holds Analyze for that file with no answer, then frees it once the run has had time to finish", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = serve(async () => { throw new TypeError("Failed to fetch"); });
    render(<ImportPage />);
    typeCsv();
    fireEvent.click(analyze());
    expect((await screen.findByRole("status", {}, { timeout: 3000 })).textContent).toContain("The reading of this file did not come back and may still be being written, so Analyze stays off");
    expect(analyze().disabled).toBe(true);
    expect(screen.queryByText("Couldn't reach the server.")).toBeNull();
    fireEvent.click(analyze());
    expect(calls).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime((PROPOSE_MAX_S + 16) * 1000); });
    expect((await screen.findByText(/The reading of this file did not come back here/)).getAttribute("role")).toBe("alert");
    expect(analyze().disabled).toBe(false);
  });

  it("a 409 busy answer holds it too, and another file is not held", async () => {
    serve(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 }));
    render(<ImportPage />);
    typeCsv();
    fireEvent.click(analyze());
    expect((await screen.findByRole("status")).textContent).toContain("is already being written");
    expect(analyze().disabled).toBe(true);
    typeCsv("NAME,AUG 17\nBEA,OFF");
    expect(analyze().disabled).toBe(false);
  });

  it("a refusal says the route's own sentence", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Only a manager can import a schedule." }), { status: 403 }));
    render(<ImportPage />);
    typeCsv();
    fireEvent.click(analyze());
    expect(await screen.findByText("Only a manager can import a schedule.")).toBeTruthy();
    expect(analyze().disabled).toBe(false);
  });

  it("PROPOSE_MAX_S is the route's own maxDuration", () => {
    const route = readFileSync("src/app/api/schedule/upload/propose/route.ts", "utf8");
    expect(PROPOSE_MAX_S).toBe(Number(route.match(/export const maxDuration = (\d+);/)?.[1]));
  });
});
