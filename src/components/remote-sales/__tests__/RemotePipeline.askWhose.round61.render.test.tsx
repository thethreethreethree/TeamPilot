// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

/**
 * Supervisor round 61: on the real page a "Whose pipeline" switch clears the deals while the next person's load, and the
 * Ask box sat inside the loaded branch, so the panel kept per person was unmounted and its paid answer lost. The Ask box
 * now stays mounted outside the loading and view switch, hidden while it can't be used.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/hooks/useCurrentUserRole", async (orig) => ({ ...((await orig()) as object), useIsSalesCoachManager: () => true, useCurrentUserRole: () => "CEO" }));
vi.mock("@/lib/hooks/useRemoteMacroMode", () => ({ useRemoteMacroMode: () => ({ enabled: false }) }));
import { RemotePipeline } from "../RemotePipeline";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const P = (id: string, name: string) => ({ id, repId: "me", name, organization: null, status: "open", stageLabel: null, source: null, amount: 100, nextCallDate: null, lastCallAt: null, callCount: 0, createdAt: "2026-11-01T00:00:00Z", openTodos: 0, nextTodo: null, sentiment: null });
const T = { open: { count: 1, amount: 100 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } };
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});
const shown = (text: string) => screen.queryAllByText(text).some((el) => !el.closest("[hidden]"));

describe("RemotePipeline Ask across a whose switch on the page (supervisor round 61)", () => {
  it("keeps the answer through Team and back to My pipeline, with the team load slow", async () => {
    let releaseTeam: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      if (url.includes("ask-pipeline") && init?.method === "POST") return json({ answer: "Openco has stalled.", citations: [], prospects: 1, capped: false });
      if (url.startsWith("/api/coach/remote/prospects") && url.includes("team")) return new Promise((r) => { releaseTeam = () => r(json({ prospects: [P("t1", "Teamco")], totals: T, viewerId: "me" })); });
      if (url.startsWith("/api/coach/remote/prospects")) return json({ prospects: [P("o1", "Openco")], totals: T, viewerId: "me" });
      return json({});
    }));
    render(<RemotePipeline />);
    await screen.findAllByText("Openco");
    fireEvent.change(screen.getByLabelText("Question about this pipeline"), { target: { value: "Which deals stall?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/ }));
    await screen.findByText("Openco has stalled.");
    fireEvent.change(screen.getByLabelText("Whose pipeline"), { target: { value: "team" } });
    await screen.findByText(/Loading pipeline/);
    expect(screen.getAllByText("Openco has stalled.").length).toBe(1);
    expect(shown("Openco has stalled.")).toBe(false);
    await act(async () => { releaseTeam?.(); });
    await screen.findAllByText("Teamco");
    expect(shown("Openco has stalled.")).toBe(false);
    fireEvent.change(screen.getByLabelText("Whose pipeline"), { target: { value: "mine" } });
    await screen.findAllByText("Openco");
    await waitFor(() => expect(shown("Openco has stalled.")).toBe(true));
  });
});
