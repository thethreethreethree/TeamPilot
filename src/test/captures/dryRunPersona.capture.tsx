// @vitest-environment jsdom
import { describe, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { capture, stubBrowserApis } from "@/test/visual";

/** C-ENAB-21: the practice page seeded from a deal, with Rehearse with. Synthetic deal. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/dashboard/sales-coach/roleplay", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
import RoleplayPage from "@/app/dashboard/sales-coach/roleplay/page";

describe("capture", () => {
  it("dry run persona", async () => {
    stubBrowserApis();
    Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;
    window.history.replaceState(null, "", "/dashboard/sales-coach/roleplay?deal=22222222-2222-4222-8222-222222222222");
    const personas = [
      { label: "Everyone on the call", persona: "On the call: the decision maker (CFO); a champion for the deal (Ops lead)." },
      { label: "The decision maker (CFO)", persona: "On the call: the decision maker (CFO), alone." },
      { label: "A champion for the deal (Ops lead)", persona: "On the call: a champion for the deal (Ops lead), alone." },
    ];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes("/dry-run") ? { title: "Practice the next call (Proposal)", persona: personas[0]!.persona, situation: "Where it stands: comparing options.", focus: "Confirm the install date", hasBrief: true, personas } : {}))));
    const { container } = render(<div className="p-4"><RoleplayPage /></div>);
    await screen.findByLabelText("Rehearse with");
    capture("dry-run-persona", container, { width: 1000, height: 900 });
  });
});
