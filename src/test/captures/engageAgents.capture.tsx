// @vitest-environment jsdom
import { describe, it, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";

/**
 * Engage → Agents after C-AI-18 condition groups (0552): an agent on a company field reads back by the field's
 * name, an any-of agent reads its conditions joined by "or", and the editor offers "All of these hold / Any one of
 * these holds" once two conditions are set.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { RemoteEngage } from "@/components/remote-sales/RemoteEngage";

const REP = "11111111-1111-4111-8111-111111111111";
const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

describe("capture", () => {
  it("engage agents with an any-of condition", async () => {
    stubBrowserApis();
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      const u = String(url);
      if (u.includes("/deal-stages")) return ok({ stages: [{ name: "Demo", kind: "open" }, { name: "Proposal", kind: "open" }] });
      if (u.includes("/api/team")) return ok({ members: [{ id: REP, full_name: "Dana Rep" }] });
      if (u.includes("/ai-fields")) return ok({ available: true, fields: [{ id: "budget-ab12cd", name: "Budget", question: "q", type: "yes_no" }] });
      if (u.includes("/on-demand-agents")) return ok({ agents: [] });
      if (u.includes("/agents"))
        return ok({
          agents: [
            { id: "a1", name: "Big or late", trigger: { kind: "call_linked", when: { min_amount: 9000, stages: ["Proposal"], match: "any" } }, actions: [{ kind: "notify", to: "owner" }], enabled: true },
            { id: "a2", name: "Budget moved", trigger: { kind: "field_changed", field: "custom", field_id: "budget-ab12cd" }, actions: [{ kind: "notify", to: "rep" }], enabled: true },
          ],
          runs: [],
        });
      if (u.includes("/trackers")) return ok({ trackers: [] });
      if (u.includes("/prospects")) return ok({ prospects: [] });
      return ok({ items: [], outcomes: [], flows: [], viewerId: "me" });
    }));
    const { container } = render(<div className="p-4"><RemoteEngage /></div>);
    fireEvent.click(await screen.findByRole("tab", { name: "Agents" }));
    await screen.findByText(/or the deal is at Proposal/);
    fireEvent.click(await screen.findByRole("button", { name: /New agent/ }));
    fireEvent.click(screen.getByRole("button", { name: "A call is added to a deal" }));
    fireEvent.change(screen.getByLabelText("Minimum deal amount"), { target: { value: "5000" } });
    fireEvent.click(await screen.findByLabelText("Proposal"));
    fireEvent.change(screen.getByLabelText("Which conditions must hold"), { target: { value: "any" } });
    capture("engage-agents", container, { width: 1100, height: 1700 });
  });
});
