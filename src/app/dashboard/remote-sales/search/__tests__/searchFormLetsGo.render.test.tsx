// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/remote-sales/search",
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/remote-sales/AskCalls", () => ({ AskCalls: () => null }));
vi.mock("@/components/remote-sales/WordsTrend", () => ({ WordsTrend: () => null }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));

import SearchCallsPage from "../page";
import { trackTyping, hasUnsentTyping } from "@/lib/ui/unsentTyping";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// Cross-exam round 21: "Submitting a form does NOT stop its boxes counting" (unsentTyping.ts, supervisor round 20).
// Round 18 kept search and filter boxes out because they are cheap to type again and a filtered list would hold an
// update and a sign-in redirect off for a whole shift. The Search calls page is a <form aria-label="Filters"> whose
// "Words said" box has no search placeholder, so a search that RAN now holds the page for as long as it is open.
describe("a search that ran does not hold the page", () => {
  it("Search calls: words typed and searched leave nothing unsent", async () => {
    const stop = trackTyping();
    try {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ calls: [], saved: [], results: [] }), { status: 200 })));
      render(<SearchCallsPage />);
      await settle();
      const box = screen.getByPlaceholderText('e.g. contract, "free trial", -price') as HTMLInputElement;
      box.focus();
      fireEvent.input(box, { target: { value: "free trial" } });
      fireEvent.change(box, { target: { value: "free trial" } });
      fireEvent.submit(box.closest("form")!);
      await settle();
      expect(box.value).toBe("free trial");
      expect(hasUnsentTyping()).toBe(false);
    } finally {
      stop();
    }
  });
});
