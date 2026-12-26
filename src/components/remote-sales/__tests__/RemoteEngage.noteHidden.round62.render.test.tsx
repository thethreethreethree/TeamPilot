// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";
import { readKeptDraft } from "@/lib/coach/remote/engage/draftKeep";

type Over = { paused?: boolean; enrolmentId?: string; prospectId?: string; dealName?: string; stepCount?: number };
const item = (o: Over = {}) => ({
  enrolmentId: o.enrolmentId ?? "e1", flowName: "After the call", prospectId: o.prospectId ?? "d1", dealName: o.dealName ?? "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: o.paused ? "paused" : "active", stepIndex: 0, stepCount: o.stepCount ?? 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: !o.paused, snoozedUntil: null, doNotContact: false,
});
beforeEach(() => { window.sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.sessionStorage.clear(); });

/**
 * Supervisor round 62 (probes copied in): a note kept on a card whose Note box is not on screen (paused elsewhere, asked
 * not to be contacted) is said and never sent unseen; words typed in Note while a Pause saved are kept.
 */
describe("Engage notes the rep cannot see are never sent (supervisor round 62)", () => {
  it("words typed in Note while a Pause is answered are kept (P1)", async () => {
    let paused = false;
    let release: (() => void) | null = null;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        await new Promise<void>((r) => { release = r; });
        paused = true;
        return new Response(JSON.stringify({ ok: true }));
      }
      if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [item({ paused })], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    const note = await screen.findByLabelText("Note");
    fireEvent.change(note, { target: { value: "Out of office" } });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Out of office. Back on the 4th, call then" } });
    await act(async () => { release!(); });
    await screen.findByText(/Coming up and paused/);
    const kept = readKeptDraft("e1:0");
    expect(kept?.note ?? "").toContain("Back on the 4th");
  });

  it("a note kept on a card then paused elsewhere is said, and Resume does not send it (P2)", async () => {
    let paused = false;
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [item({ paused }), item({ enrolmentId: "e2", prospectId: "d2", dealName: "Beta" })], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    await screen.findAllByLabelText("Note");
    fireEvent.change(screen.getAllByLabelText("Note")[0]!, { target: { value: "Private thought, not to send" } });
    // Paused in another tab; the rep marks Beta sent, which re-reads the list.
    paused = true;
    const sent = screen.getAllByRole("button", { name: "Mark sent" });
    fireEvent.click(sent[sent.length - 1]!);
    await screen.findByText(/Coming up and paused/);
    const resume = await screen.findByRole("button", { name: /Resume/ });
    expect(screen.getByText(/Your note is kept and not sent: “Private thought, not to send”/)).toBeTruthy();
    fireEvent.click(resume);
    await waitFor(() => expect(posts.some((p) => p.kind === "resume")).toBe(true));
    expect(posts.find((p) => p.kind === "resume")?.note).toBeUndefined();
  });

  it("Take them out of this flow, shown when they asked not to be contacted, does not send a kept note; Clear it forgets it", async () => {
    window.sessionStorage.setItem("elostate-engage-draft:e1:0", JSON.stringify({ draft: null, subject: null, paidShown: false, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "Kept words", savedAt: Date.now() }));
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [{ ...item(), doNotContact: true }], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    expect(await screen.findByText(/Your note is kept and not sent: “Kept words”/)).toBeTruthy();
    expect(screen.queryByLabelText("Note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
    await waitFor(() => expect(screen.queryByText(/Your note is kept/)).toBeNull());
    await waitFor(() => expect(readKeptDraft("e1:0")).toBeNull());
    window.sessionStorage.setItem("elostate-engage-draft:e1:0", JSON.stringify({ draft: null, subject: null, paidShown: false, beforeRephrase: null, paidBeforeRephrase: false, draftOpened: [], templateUsed: null, note: "Kept again", savedAt: Date.now() }));
    cleanup();
    render(<RemoteEngage />);
    await screen.findByText(/Your note is kept and not sent: “Kept again”/);
    fireEvent.click(screen.getAllByRole("button", { name: "Take them out of this flow" })[0]!);
    await waitFor(() => expect(posts.some((p) => p.kind === "remove")).toBe(true));
    expect(posts.find((p) => p.kind === "remove")?.note).toBeUndefined();
  });
});
