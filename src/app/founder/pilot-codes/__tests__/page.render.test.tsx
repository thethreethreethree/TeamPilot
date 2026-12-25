// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/** /founder/pilot-codes: a failed read is said, with a Try again link back to this page, never "refresh". 2026-12-24. */
const state: { error: unknown; data: unknown[] } = { error: null, data: [] };

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("notFound"); } }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: async () => ({}) }));
vi.mock("@/lib/crm/vendorAuth", () => ({ getVendorCompanyId: () => "v", isVendorAdmin: () => true }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        order: async () => ({ data: state.data, error: state.error }),
        in: async () => ({ data: [], error: null }),
      }),
    }),
  }),
}));

import Page from "../page";

afterEach(() => { cleanup(); state.error = null; state.data = []; });

describe("founder pilot codes page", () => {
  it("a failed read says so and offers Try again, linking back to this page", async () => {
    state.error = { message: "boom" };
    render(await Page());
    expect(screen.getByRole("alert").textContent).toMatch(/couldn.t load pilot codes/i);
    const link = screen.getByRole("link", { name: /try again/i });
    expect(link.getAttribute("href")).toBe("/founder/pilot-codes");
    expect(screen.queryByText(/refresh to retry/i)).toBeNull();
  });

  it("a read that lands shows the tracker, not the failure line", async () => {
    render(await Page());
    expect(screen.queryByText(/couldn.t load pilot codes/i)).toBeNull();
    expect(screen.getByRole("heading", { name: /pilot access codes/i })).toBeTruthy();
  });
});
