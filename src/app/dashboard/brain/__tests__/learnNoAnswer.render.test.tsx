// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LEARN_MAX_S } from "@/lib/brain/learnHold";
import { claimStaleMs, LOST_MARGIN_MS } from "@/lib/http/lostAnswer";

/**
 * Batch I (2026-12-24): a learning cycle with no answer (a gateway timeout on a long cycle) said "Learning cycle
 * failed — server returned 504". The cycle may have run and logged its changes; a second press runs another one.
 */
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/brain/LearningVisibleSection", () => ({ LearningVisibleSection: () => null }));
import BrainPage from "../page";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const state = {
  brain: { version: 3, systemPromptAddendum: "", knownPatterns: [], disabledSuggestions: [], validatedMethods: [], lastLearningAt: null, lastLearningSummary: null, updatedAt: "2026-12-01T00:00:00Z" },
  gate: { guidanceEnabled: true, guidanceEnabledAt: null, guidanceUnlockAt: null },
  evolution: [],
};

// Sweep 2026-12-26: a lost or busy answer holds Run learning cycle until a run from that press has had time to finish,
// and the brain is read again, since a cycle saves what it learns there. "Learning cycle failed" invited a second paid
// cycle and a second append to the log.
const serve = (post: () => Promise<Response>) => {
  const seen = { reads: 0, posts: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/brain/learn" && init?.method === "POST") { seen.posts += 1; return post(); }
    seen.reads += 1;
    return new Response(JSON.stringify(state), { status: 200 });
  }));
  return seen;
};
const runButton = () => screen.getByRole("button", { name: /Run learning cycle|Running/ }) as HTMLButtonElement;

describe("Brain learning cycle with no answer", () => {
  it("no answer: holds the button with its reason, reads the brain again, and a second press sends nothing", async () => {
    const seen = serve(() => Promise.reject(new TypeError("Failed to fetch")));
    render(<BrainPage />);
    await screen.findByRole("button", { name: /Run learning cycle/ });
    const before = seen.reads;
    fireEvent.click(runButton());
    const line = await screen.findByText(/did not answer and may still be running, so Run learning cycle stays off/);
    expect(line.getAttribute("role")).toBe("status");
    await waitFor(() => expect(seen.reads).toBe(before + 1));
    await waitFor(() => expect(runButton().disabled).toBe(true));
    fireEvent.click(runButton());
    expect(seen.posts).toBe(1);
    expect(screen.queryByText(/Learning cycle failed/)).toBeNull();
  });

  it("the route's busy answer holds the button and says a cycle is already running", async () => {
    const seen = serve(async () => new Response(JSON.stringify({ error: "This is still being worked on. Check again in a minute.", building: true }), { status: 409 }));
    render(<BrainPage />);
    await screen.findByRole("button", { name: /Run learning cycle/ });
    fireEvent.click(runButton());
    expect((await screen.findByText(/already running for this company/)).getAttribute("role")).toBe("status");
    await waitFor(() => expect(runButton().disabled).toBe(true));
    fireEvent.click(runButton());
    expect(seen.posts).toBe(1);
  });

  // Review round 47: a gateway timeout is the platform stopping the cycle before it let go of its claim, so the button
  // is held until that claim goes stale (the route's time + 60 s from the press, plus the margin), never "failed".
  it("a gateway timeout says the cycle stopped, reads the brain again, holds until the server lets go, then frees it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const seen = serve(async () => new Response("<html>Gateway Timeout</html>", { status: 504 }));
    render(<BrainPage />);
    await screen.findByRole("button", { name: /Run learning cycle/ });
    const before = seen.reads;
    fireEvent.click(runButton());
    expect((await screen.findByText(/stopped before it finished, so Run learning cycle stays off until the server has let go/)).getAttribute("role")).toBe("status");
    await waitFor(() => expect(seen.reads).toBe(before + 1));
    await act(async () => { vi.advanceTimersByTime((LEARN_MAX_S + 15 + 5) * 1000); });
    expect(runButton().disabled).toBe(true);
    fireEvent.click(runButton());
    expect(seen.posts).toBe(1);
    await act(async () => { vi.advanceTimersByTime(claimStaleMs(LEARN_MAX_S) + LOST_MARGIN_MS - (LEARN_MAX_S + 15 + 5) * 1000 + 2000); });
    expect((await screen.findByText(/has had time to finish\. Anything it learned is in the brain below/)).getAttribute("role")).toBe("alert");
    // Once on the lost answer, once more when the hold frees.
    await waitFor(() => expect(seen.reads).toBe(before + 2));
    await waitFor(() => expect(runButton().disabled).toBe(false));
    expect(screen.queryByText(/Learning cycle failed/)).toBeNull();
  });

  it("a refusal keeps the route's words and holds nothing", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Only an admin can run a learning cycle." }), { status: 403 }));
    render(<BrainPage />);
    await screen.findByRole("button", { name: /Run learning cycle/ });
    fireEvent.click(runButton());
    expect(await screen.findByText("Only an admin can run a learning cycle.")).toBeTruthy();
    expect(screen.queryByText(/stays off/)).toBeNull();
    await waitFor(() => expect(runButton().disabled).toBe(false));
  });

  it("the hold window is the route's own maxDuration", () => {
    const route = readFileSync(join(process.cwd(), "src/app/api/brain/learn/route.ts"), "utf8");
    expect(route).toMatch(new RegExp(`export const maxDuration = ${LEARN_MAX_S};`));
  });
});
