// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * cx54 (survivor M8): after an AI draft that was told what the buyer opened, picking a template replaces the email with
 * the template's text. The "The draft was also told that someone on the buyer's side opened ..." line must go, because
 * the email on screen is no longer that draft. No existing test picks a template after such a draft, so deleting
 * pickTemplate's setDraftOpened([]) passed every test.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
import { RemoteEngage } from "@/components/remote-sales/RemoteEngage";

const item = {
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 1,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: "Hi", subject: "Hi Dana", text: "Hello" },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true,
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage draft · a template replaces a draft that was told about opens", () => {
  it("drops the opened-collateral line once a template replaces the draft", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/engage/draft")) return new Response(JSON.stringify({ draft: "Hi Dana,\nHappy to walk through the deck.", citations: [], sessionId: "s1", opened: ["Pricing deck"] }));
      if (u.includes("/templates")) return new Response(JSON.stringify({ templates: [{ id: "t1", kind: "template", name: "After demo", subject: "Next", body: "Hi {first_name}", isCompany: true, mine: false, updatedAt: "x" }] }));
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [item], outcomes: [], viewerId: "me" } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByText("Draft from the last call"));
    await screen.findByText(/The draft was also told that someone/);
    fireEvent.change(await screen.findByLabelText("Use a template"), { target: { value: "t1" } });
    expect((screen.getByLabelText("Email draft") as HTMLTextAreaElement).value).toBe("Hi Dana");
    expect(screen.queryByText(/The draft was also told that someone/)).toBeNull();
  });
});
