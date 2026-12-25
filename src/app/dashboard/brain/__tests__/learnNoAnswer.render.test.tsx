// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MAY_HAVE_GONE_THROUGH } from "@/lib/http/fetchJson";

/**
 * Batch I (2026-12-24): a learning cycle with no answer (a gateway timeout on a long cycle) said "Learning cycle
 * failed — server returned 504". The cycle may have run and logged its changes; a second press runs another one.
 */
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/brain/LearningVisibleSection", () => ({ LearningVisibleSection: () => null }));
import BrainPage from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const state = {
  brain: { version: 3, systemPromptAddendum: "", knownPatterns: [], disabledSuggestions: [], validatedMethods: [], lastLearningAt: null, lastLearningSummary: null, updatedAt: "2026-12-01T00:00:00Z" },
  gate: { guidanceEnabled: true, guidanceEnabledAt: null, guidanceUnlockAt: null },
  evolution: [],
};

describe("Brain learning cycle with no answer", () => {
  it("says the cycle may have run and reads the brain again, never 'failed'", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/brain/learn" && init?.method === "POST") return new Response("<html>Gateway Timeout</html>", { status: 504 });
      reads += 1;
      return new Response(JSON.stringify(state), { status: 200 });
    }));
    render(<BrainPage />);
    const run = await screen.findByRole("button", { name: /Run learning cycle/ });
    const before = reads;
    fireEvent.click(run);
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(before + 1));
    expect(screen.queryByText(/Learning cycle failed/)).toBeNull();
  });

  it("a refusal keeps the route's words", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      url === "/api/brain/learn" && init?.method === "POST"
        ? new Response(JSON.stringify({ error: "Only an admin can run a learning cycle." }), { status: 403 })
        : new Response(JSON.stringify(state), { status: 200 })));
    render(<BrainPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Run learning cycle/ }));
    expect(await screen.findByText("Only an admin can run a learning cycle.")).toBeTruthy();
    expect(screen.queryByText(MAY_HAVE_GONE_THROUGH)).toBeNull();
  });
});
