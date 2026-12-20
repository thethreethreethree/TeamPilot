// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Engage → Today, a step already recorded (0556). Pinned: when the server says the step was already recorded (a double
 * click, another tab), the screen moves on and reloads the list with no error; any other refusal still shows its words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
import { RemoteEngage } from "../RemoteEngage";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const item = {
  enrolmentId: "e1", flowName: "After the call", prospectId: "d1", dealName: "Acme renewal", contactName: "Dana Smith", contactTitle: "VP",
  contactEmail: "dana@example.com", contactPhone: null, state: "active", stepIndex: 0, stepCount: 2,
  step: { kind: "task", delay: { amount: 0, unit: "business_days" }, title: "Research Dana", subject: "", text: "" },
  dueAt: new Date(Date.now() - 3_600_000).toISOString(), overdue: true,
};
function serve(answer: Record<string, unknown>) {
  const seen = { lists: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify(answer), { status: 409 });
    if (String(url).includes("/templates")) return new Response(JSON.stringify({ templates: [] }));
    if (String(url).includes("/enrolments")) {
      seen.lists += 1;
      return new Response(JSON.stringify({ items: [item], outcomes: [], viewerId: "me" }));
    }
    return new Response(JSON.stringify({ flows: [] }));
  }));
  return seen;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Engage → Today · a step already recorded (0556)", () => {
  it("already recorded: no error, the list reloads", async () => {
    const seen = serve({ error: "That step was already recorded.", already: true });
    render(<RemoteEngage />);
    const done = await screen.findByRole("button", { name: "Done" });
    const before = seen.lists;
    fireEvent.click(done);
    await waitFor(() => expect(seen.lists).toBeGreaterThan(before));
    expect(screen.queryByText("That step was already recorded.")).toBeNull();
  });
  it("any other refusal shows its words", async () => {
    serve({ error: "That doesn't apply to this step." });
    render(<RemoteEngage />);
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(await screen.findByText("That doesn't apply to this step.")).toBeTruthy();
  });
});
