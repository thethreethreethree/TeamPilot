// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

const PREFIX = "elostate-engage-draft:";
type Over = { enrolmentId?: string; prospectId?: string; dealName?: string; title?: string };
const item = (o: Over = {}) => ({
  enrolmentId: o.enrolmentId ?? "e1", flowName: "After the call", prospectId: o.prospectId ?? "d1", dealName: o.dealName ?? "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: o.title ?? "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true, snoozedUntil: null,
});
const kept = (step: string) =>
  JSON.stringify({ draft: "Paid AI draft", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "", step, savedAt: Date.now() });
function serve(items: () => unknown[], post?: (b: { kind?: string }) => void) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      post?.(JSON.parse(String(init.body)) as { kind?: string });
      return new Response(JSON.stringify({ ok: true }));
    }
    if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: items(), outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
}
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); window.localStorage.clear(); });

describe("cx63: a paid Engage draft on a card whose step was renamed while open", () => {
  it("F3: is either marked as saved nowhere, or read back after the card remounts — never silently lost", async () => {
    window.sessionStorage.setItem(`${PREFIX}e1:0`, kept("email|Step 1"));
    let renamed = false;
    const gets = { n: 0 };
    serve(() => { gets.n += 1; return [item({ title: renamed ? "Break-up email" : "Step 1" }), item({ enrolmentId: "e2", prospectId: "d2", dealName: "Beta" })]; }, (b) => { if (b.kind === "skip_step") renamed = true; });
    render(<RemoteEngage />);
    await screen.findByDisplayValue("Paid AI draft");
    // Another card's action reloads the list; the flow was edited meanwhile (step 1 renamed). The card stays and shows the draft.
    fireEvent.click(screen.getAllByRole("button", { name: "Skip this step" })[1]!);
    await waitFor(() => expect(gets.n).toBeGreaterThanOrEqual(2));
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.getByDisplayValue("Paid AI draft")).toBeTruthy();
    const markedBefore = !!document.querySelector('[data-unsent="result"]');
    // The page reloads (or the card remounts: snooze, Order, Mine/Team).
    cleanup();
    render(<RemoteEngage />);
    await screen.findAllByRole("button", { name: "Skip this step" });
    await new Promise((r) => setTimeout(r, 50));
    const readBack = !!screen.queryByDisplayValue("Paid AI draft");
    expect({ markedBefore, readBack }).not.toEqual({ markedBefore: false, readBack: false });
  });
});
