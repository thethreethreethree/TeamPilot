// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

const PREFIX = "elostate-engage-draft:";
type Over = { doNotContact?: boolean | null; paused?: boolean; enrolmentId?: string; prospectId?: string; dealName?: string; stepCount?: number; title?: string };
const item = (o: Over = {}) => ({
  enrolmentId: o.enrolmentId ?? "e1", flowName: "After the call", prospectId: o.prospectId ?? "d1", dealName: o.dealName ?? "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: o.paused ? "paused" : "active", stepIndex: 0, stepCount: o.stepCount ?? 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: o.title ?? "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: !o.paused, snoozedUntil: null, ...(o.doNotContact !== undefined ? { doNotContact: o.doNotContact } : {}),
});
function serve(items: () => unknown[], post?: (b: { kind?: string; note?: string }) => Promise<void> | void) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body)) as { kind?: string; note?: string };
      await post?.(b);
      return new Response(JSON.stringify({ ok: true }));
    }
    if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
    return new Response(JSON.stringify(u.includes("/enrolments") ? { items: items(), outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
  }));
}
beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); window.localStorage.clear(); });

describe("Engage: a kept note on a card whose contact could not be checked (cross-exam round 63, mutation M5b)", () => {
  it("has no Note box, so its kept words are said on the card instead of vanishing", async () => {
    window.sessionStorage.setItem(`${PREFIX}e1:0`, JSON.stringify({ draft: null, subject: null, paidShown: false, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "Call back Monday", step: "email|Step 1", savedAt: Date.now() }));
    serve(() => [item({ doNotContact: null })]);
    render(<RemoteEngage />);
    expect(await screen.findByText(/Your note is kept and not sent: “Call back Monday”/)).toBeTruthy();
    expect(screen.queryByLabelText("Note")).toBeNull();
  });
});
