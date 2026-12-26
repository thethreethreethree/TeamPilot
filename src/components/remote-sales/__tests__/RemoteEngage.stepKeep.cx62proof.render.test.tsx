// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";
import { hasUnsentTyping } from "@/lib/ui/unsentTyping";

const PREFIX = "elostate-engage-draft:";
type Over = { paused?: boolean; enrolmentId?: string; prospectId?: string; dealName?: string; stepCount?: number; title?: string };
const item = (o: Over = {}) => ({
  enrolmentId: o.enrolmentId ?? "e1", flowName: "After the call", prospectId: o.prospectId ?? "d1", dealName: o.dealName ?? "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: o.paused ? "paused" : "active", stepIndex: 0, stepCount: o.stepCount ?? 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: o.title ?? "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: !o.paused, snoozedUntil: null,
});
const kept = (step: string) =>
  JSON.stringify({ draft: "Kept draft", subject: null, paidShown: true, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "", step, savedAt: Date.now() });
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

describe("cx62: Engage keeps a step's words", () => {
  it("words added to the Note while a Pause is being saved are not wiped", async () => {
    let paused = false;
    let release: (() => void) | null = null;
    serve(() => [item({ paused })], async (b) => {
      if (b.kind === "pause") {
        await new Promise<void>((r) => { release = r; });
        paused = true;
      }
    });
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Note"), { target: { value: "Out of office" } });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(release).not.toBeNull());
    // Typed while the pause is saved: these words were never sent.
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Out of office, back Monday" } });
    await act(async () => { release!(); });
    await screen.findByText(/Coming up and paused/);
    await new Promise((r) => setTimeout(r, 50));
    // The paused card has no Note box (supervisor round 62): the words left are said there and kept, not sent.
    // Only the words added are kept (supervisor round 63): "Out of office" was saved with the pause.
    expect(screen.getByText(/Your note is kept and not sent: “back Monday”/)).toBeTruthy();
  });

  it("a paid draft kept for step 1 is still read back after a step is added at the end of the flow (stepCount 2 -> 3)", async () => {
    window.sessionStorage.setItem(`${PREFIX}e1:0`, kept("email|Step 1|2"));
    serve(() => [item({ stepCount: 3 })]);
    render(<RemoteEngage />);
    // A card showing a kept draft offers no "Draft from the last call", so the draft itself is what is looked for.
    expect(await screen.findByDisplayValue("Kept draft")).toBeTruthy();
  });

  it("a draft on screen for a step renamed in the flow is not re-kept as the renamed step's draft", async () => {
    window.sessionStorage.setItem(`${PREFIX}e1:0`, kept("email|Step 1|2"));
    let renamed = false;
    const gets = { n: 0 };
    serve(() => { gets.n += 1; return [item({ title: renamed ? "Break-up email" : "Step 1" }), item({ enrolmentId: "e2", prospectId: "d2", dealName: "Beta" })]; }, (b) => { if (b.kind === "skip_step") renamed = true; });
    render(<RemoteEngage />);
    await screen.findByDisplayValue("Kept draft");
    // Another card's action reloads the list; the flow was edited meanwhile (step 1 renamed).
    fireEvent.click(screen.getAllByRole("button", { name: "Skip this step" })[1]!);
    await waitFor(() => expect(gets.n).toBeGreaterThanOrEqual(2));
    await new Promise((r) => setTimeout(r, 100));
    const raw = JSON.parse(window.sessionStorage.getItem(`${PREFIX}e1:0`) ?? "{}") as { draft?: string; step?: string };
    // The draft written for "Step 1" must not now be kept (and shown after a reload) as "Break-up email"'s draft.
    expect(raw.draft === "Kept draft" && (raw.step === "email|Break-up email" || raw.step === "email|Break-up email|2")).toBe(false);
  });
  it("a paid draft on screen for a step renamed in the flow holds the update, since a reload no longer finds it (supervisor round 63)", async () => {
    window.sessionStorage.setItem(`${PREFIX}e1:0`, kept("email|Step 1"));
    let renamed = false;
    const gets = { n: 0 };
    serve(() => { gets.n += 1; return [item({ title: renamed ? "Break-up email" : "Step 1" }), item({ enrolmentId: "e2", prospectId: "d2", dealName: "Beta" })]; }, (b) => { if (b.kind === "skip_step") renamed = true; });
    render(<RemoteEngage />);
    await screen.findByDisplayValue("Kept draft");
    expect(hasUnsentTyping()).toBe(false);
    fireEvent.click(screen.getAllByRole("button", { name: "Skip this step" })[1]!);
    await waitFor(() => expect(gets.n).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(hasUnsentTyping()).toBe(true));
  });
});
