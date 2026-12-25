// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Sweep 2026-12-25: the dismissal dialog closes when the dismissal lands, so words typed into the reason while it saved
 * were lost with it. The reason is read-only while it saves, and editable again if it is refused.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/problems", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/data/signals", () => ({ fetchSignals: async () => ({ signals: [], mode: "live-empty" }) }));
vi.mock("@/lib/data/problems", () => ({
  fetchProblems: async () => ({
    mode: "live-data",
    problems: [{ id: "p1", kind: "process", title: "Handoffs stall", diagnosis: null, status: "draft", surfaced_at: null, resolved_at: null, created_at: "2026-12-20T00:00:00Z", signalCount: 3 }],
  }),
}));
import Page from "../page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Dismiss with reason", () => {
  it("the reason cannot be changed while the dismissal saves, and can again after a refusal", async () => {
    const st = { release: () => {} };
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        await new Promise<void>((r) => { st.release = r; });
        return new Response(JSON.stringify({ error: "Couldn't update the problem." }), { status: 400 });
      }
      return new Response("{}", { status: 404 });
    }));
    render(<Page />);
    fireEvent.click(await screen.findByRole("button", { name: /^Dismiss$/ }));
    const box = screen.getByLabelText("Dismissal reason") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Already fixed upstream by the new intake form." } });
    expect(box.readOnly).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Dismiss with reason/ }));
    expect((screen.getByLabelText("Dismissal reason") as HTMLTextAreaElement).readOnly).toBe(true);
    await act(async () => { st.release(); });
    expect((await screen.findAllByText("Couldn't update the problem.")).length).toBeGreaterThan(0);
    expect((screen.getByLabelText("Dismissal reason") as HTMLTextAreaElement).readOnly).toBe(false);
  });
});
