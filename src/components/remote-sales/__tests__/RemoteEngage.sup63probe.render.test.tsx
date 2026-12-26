// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "../RemoteEngage";

const item = (paused: boolean) => ({
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: paused ? "paused" : "active", stepIndex: 0, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Step 1", subject: "Subject 1", text: "Body of the flow step" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: !paused, snoozedUntil: null, doNotContact: false,
});
beforeEach(() => { window.sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });

describe("sup63: words added to a note while a Pause saved", () => {
  it("the paused card does not say the already-sent words were not sent, and Resume+Mark sent does not send them twice", async () => {
    let paused = false;
    let release: (() => void) | null = null;
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        const b = JSON.parse(String(init.body)); posts.push(b);
        if (b.kind === "pause") { await new Promise<void>((r) => { release = r; }); paused = true; }
        if (b.kind === "resume") paused = false;
        return new Response(JSON.stringify({ ok: true }));
      }
      if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [item(paused)], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    fireEvent.change(await screen.findByLabelText("Note"), { target: { value: "Out of office" } });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Out of office. Back on the 4th" } });
    await act(async () => { release!(); });
    await screen.findByText(/Coming up and paused/);
    const line = screen.queryByText(/Your note is kept and not sent/)?.textContent ?? "";
    expect(line).toMatch(/Your note is kept and not sent: “Back on the 4th”/);
    fireEvent.click(await screen.findByRole("button", { name: /Resume/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Mark sent" }));
    await waitFor(() => expect(posts.some((p) => p.kind === "complete_step")).toBe(true));
    const pauseNote = String(posts.find((p) => p.kind === "pause")?.note);
    const doneNote = String(posts.find((p) => p.kind === "complete_step")?.note);
    expect(pauseNote).toBe("Out of office");
    expect(doneNote.includes(pauseNote)).toBe(false);
  });
});
