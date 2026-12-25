// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 36, D3: a prospect whose add got no answer, and that the list read again does not show, left Add to
 * pipeline live with the same name; the route makes a new deal on every add, so one more press made two.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemotePipeline } from "../RemotePipeline";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const list = () => new Response(JSON.stringify({ prospects: [], totals: { open: { count: 0, amount: 0 }, won: { count: 0, amount: 0 }, lost: { count: 0, amount: 0 } }, viewerId: "r" }));

describe("adding a prospect after a lost answer (round 36)", () => {
  it("Add to pipeline waits until the name changes, and says why", async () => {
    const seen = { posts: 0, reads: 0 };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { method?: string }) => {
      if (url === "/api/coach/remote/prospects" && init?.method === "POST") { seen.posts += 1; throw new TypeError("Failed to fetch"); }
      if (url.startsWith("/api/coach/remote/prospects")) { seen.reads += 1; return list(); }
      return new Response(JSON.stringify({}));
    }));
    render(<RemotePipeline />);
    fireEvent.click(await screen.findByRole("button", { name: /New prospect/ }));
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme" } });
    const add = () => screen.getByRole("button", { name: /Add to pipeline|Adding/ }) as HTMLButtonElement;
    fireEvent.click(add());
    expect(await screen.findByText(/it is not there yet: press Try again to read it once more, or change the name to add it again\./)).toBeTruthy();
    await waitFor(() => expect(add().disabled).toBe(true));
    fireEvent.click(add());
    expect(seen.posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Prospect name"), { target: { value: "Acme Corp" } });
    expect(add().disabled).toBe(false);
  });
});
