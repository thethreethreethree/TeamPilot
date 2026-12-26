import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The support inbox's page gate (C-COM-14, cross-exam round 50): a customer admin who guesses the URL gets notFound(), a
 * vendor admin gets the page; and the sidebar shows "Support requests" only to the vendor company.
 */
const st = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/supabase/auth-helpers", () => ({ getCurrentAuthContext: vi.fn(async () => st.ctx) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.hoisted(() => { process.env.CARE_DEFAULT_TENANT_ID = "vendor"; });
import AdminSupportLayout from "../layout";

beforeEach(() => { st.ctx = null; });

describe("/dashboard/admin/support layout", () => {
  it("a customer admin, a vendor member who is not an admin, and no session get notFound", async () => {
    for (const ctx of [{ isAdmin: true, companyId: "acme", userId: "u" }, { isAdmin: false, companyId: "vendor", userId: "u" }, null]) {
      st.ctx = ctx;
      await expect(AdminSupportLayout({ children: "inbox" })).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });
  it("a vendor admin gets the page", async () => {
    st.ctx = { isAdmin: true, companyId: "vendor", userId: "u" };
    const el = await AdminSupportLayout({ children: "inbox" });
    expect((el as { props: { children: unknown } }).props.children).toBe("inbox");
  });
  it("the sidebar's Support requests item is vendor-only", () => {
    const src = readFileSync(join(process.cwd(), "src/components/layout/Sidebar.tsx"), "utf8");
    const item = src.slice(src.indexOf('label: "Support requests"'), src.indexOf('label: "Support requests"') + 200);
    expect(item).toMatch(/href: "\/dashboard\/admin\/support",[\s\S]*vendorOnly: true/);
  });
});
