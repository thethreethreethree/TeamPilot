// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import { readFileSync } from "node:fs";

/**
 * Review round 47: an add with no answer read the list straight back and, when the prospect was absent, offered "Add to
 * pipeline again anyway" at once. A read can land before the insert finishes, so that invited a second deal. Before the
 * prospects route's time plus the margin has passed since the press, the add is held behind a role="status" line with a
 * Check again that only reads; the list is read once more by itself when that time is up.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";
import { PROSPECTS_ROUTE_MAX_S } from "@/lib/coach/remote/prospectsRouteWindow";

const list = () => new Response(JSON.stringify({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));
const RUNNING = /^The server did not answer, and the list read again does not show this prospect yet, but it may still be being added/;

let clock = Date.parse("2026-12-26T10:00:00Z");
beforeEach(() => {
  clock = Date.parse("2026-12-26T10:00:00Z");
  vi.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function stub() {
  const seen = { posts: 0, reads: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
    if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
    if (url.startsWith("/api/coach/remote/prospects")) { seen.reads += 1; return list(); }
    return new Response(JSON.stringify({}));
  }));
  return seen;
}
/** Whether "again anyway" was ever on the page, even for one render. */
function watchAgainAnyway() {
  const seen = { any: false };
  const obs = new MutationObserver(() => { if (/again anyway/.test(document.body.textContent ?? "")) seen.any = true; });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  return { seen, stop: () => obs.disconnect() };
}
const add = () => screen.getByRole("button", { name: /Add to pipeline|Adding/ }) as HTMLButtonElement;
async function pressAdd() {
  render(<RemotePipeline />);
  fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
  fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
  fireEvent.click(add());
}

describe("adding a prospect whose answer was lost, read inside the route's time (review round 47)", () => {
  it("holds Add behind a status line and a Check again that only reads; after the time a read that works offers again anyway", async () => {
    const seen = stub();
    const watch = watchAgainAnyway();
    await pressAdd();
    const line = (await screen.findByText(RUNNING)).closest("[role=status]") as HTMLElement;
    expect(line).toBeTruthy();
    expect(add().disabled).toBe(true);
    expect(add().textContent).toBe("Add to pipeline");
    clock += 30_000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(add().disabled).toBe(true);
    watch.stop();
    expect(watch.seen.any).toBe(false);
    clock += (PROSPECTS_ROUTE_MAX_S + 16) * 1000 - 30_000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/so it was probably not added\. Press Add to pipeline again anyway/)).toBeTruthy();
    expect(screen.queryByText(RUNNING)).toBeNull();
    expect(add().textContent).toBe("Add to pipeline again anyway");
    expect(seen.posts).toBe(1);
    expect((screen.getByLabelText("Prospect name") as HTMLInputElement).value).toBe("Acme");
  });

  it("the hold reads the list by itself when the time is up", async () => {
    vi.restoreAllMocks();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const seen = stub();
    render(<RemotePipeline />);
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    fireEvent.click(screen.getByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    fireEvent.click(add());
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(screen.getByText(RUNNING)).toBeTruthy();
    const reads = seen.reads;
    await act(async () => { await vi.advanceTimersByTimeAsync((PROSPECTS_ROUTE_MAX_S + 14) * 1000); });
    expect(screen.getByText(RUNNING)).toBeTruthy();
    expect(seen.reads).toBe(reads);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    expect(seen.reads).toBe(reads + 1);
    expect(screen.getByText(/so it was probably not added\. Press Add to pipeline again anyway/)).toBeTruthy();
    expect(seen.posts).toBe(1);
  });

  it("PROSPECTS_ROUTE_MAX_S is the prospects route's own maxDuration", () => {
    const route = readFileSync("src/app/api/coach/remote/prospects/route.ts", "utf8");
    expect(Number(route.match(/^export const maxDuration = (\d+);/m)?.[1])).toBe(PROSPECTS_ROUTE_MAX_S);
  });
});
