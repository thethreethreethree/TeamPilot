import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

// The Remote Sales layout's decisions (cross-examination round 2, 2026-12-24, coverage gap): who is held on the
// no-access page, who is sent to the hub, and which accounts get the covering shell and the way back to Sales Coach.
const st = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  profile: null as Record<string, unknown> | null,
  redirectTo: null as string | null,
}));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: st.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: st.profile, error: null }) }) }) }),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    st.redirectTo = to;
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("@/components/auth/ModuleNoAccess", () => ({ ModuleNoAccess: () => null }));
vi.mock("@/components/remote-sales/RemoteSalesShell", () => ({ RemoteSalesShell: () => null }));

import RemoteSalesLayout from "../layout";
import { ModuleNoAccess } from "@/components/auth/ModuleNoAccess";
import { RemoteSalesShell } from "@/components/remote-sales/RemoteSalesShell";

const run = async () => (await RemoteSalesLayout({ children: "page" })) as ReactElement<Record<string, unknown>>;
const member = (access: string | null) => ({ role: "Member", sales_coach_role: "rep", companies: { access_module: access } });
const outsider = (access: string | null) => ({ role: "Member", sales_coach_role: null, companies: { access_module: access } });

beforeEach(() => {
  st.user = { id: "u1" };
  st.profile = null;
  st.redirectTo = null;
});

describe("Remote Sales layout", () => {
  it("a Remote-Sales-only member gets the covering shell with no way back", async () => {
    st.profile = member("remote_sales");
    const el = await run();
    expect(el.type).toBe(RemoteSalesShell);
    expect(el.props.locked).toBe(true);
    expect(el.props.backTo).toBeNull();
  });

  it("a Sales-Coach-only member gets the covering shell and the way back to Sales Coach", async () => {
    st.profile = member("sales_coach");
    const el = await run();
    expect(el.type).toBe(RemoteSalesShell);
    expect(el.props.locked).toBe(true);
    expect(el.props.backTo).toEqual({ href: "/dashboard/sales-coach", label: "Sales Coach" });
  });

  it("an unlocked member keeps the hub frame", async () => {
    st.profile = member(null);
    const el = await run();
    expect(el.type).toBe(RemoteSalesShell);
    expect(el.props.locked).toBe(false);
    expect(el.props.backTo).toBeNull();
  });

  it("a non-member of a Remote-Sales-only company is held on the Remote Sales no-access page, not looped", async () => {
    st.profile = outsider("remote_sales");
    const el = await run();
    expect(el.type).toBe(ModuleNoAccess);
    expect(el.props.module).toBe("remote_sales");
  });

  it("a non-member of a Sales-Coach-only company is held on the Sales Coach no-access page", async () => {
    st.profile = outsider("sales_coach");
    const el = await run();
    expect(el.type).toBe(ModuleNoAccess);
    expect(el.props.module).toBe("sales_coach");
  });

  it("a non-member of an unlocked company goes to the hub", async () => {
    st.profile = outsider(null);
    await expect(run()).rejects.toThrow("NEXT_REDIRECT");
    expect(st.redirectTo).toBe("/dashboard");
  });
});
