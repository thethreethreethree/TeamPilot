// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Review round 59: once a step is marked sent, the person's next step is a new card, so nothing left on the last step's
 * card (its note, a draft, a picked subject) shows on the next one.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const step = (i: number) => ({
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme", contactName: "Dana", contactTitle: null,
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: i, stepCount: 2,
  step: { kind: "email", delay: { amount: 0, unit: "business_days" }, title: `Step ${i + 1}`, subject: `Subject ${i + 1}`, text: `Body ${i + 1}` },
  dueAt: new Date(Date.now() - 60_000).toISOString(), overdue: true,
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage's next step after Mark sent (round 59)", () => {
  it("comes up on a fresh card, without the last step's note", async () => {
    let at = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        at = 1;
        return new Response(JSON.stringify({ ok: true }));
      }
      const u = String(url);
      return new Response(JSON.stringify(u.includes("/enrolments") ? { items: [step(at)], outcomes: [], viewerId: "me" } : u.includes("/api/team") ? { members: [] } : { flows: [] }));
    }));
    render(<RemoteEngage />);
    await screen.findByText(/step 1 of 2/);
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Sent the deck" } });
    fireEvent.click(screen.getByRole("button", { name: "Mark sent" }));
    await screen.findByText(/step 2 of 2/);
    await waitFor(() => expect((screen.getByLabelText("Note") as HTMLInputElement).value).toBe(""));
  });
});
