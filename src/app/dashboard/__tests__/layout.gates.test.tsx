import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The dashboard's two server gates (review 2026-12-14).
 *  · onboarding: a failed profile read sent a set-up user to /onboarding. It throws to the error boundary now.
 *  · forced password change (0235): ANY read error stood the gate down, so a transient failure let a user still on a
 *    shared team password into the app. Only the missing column (42703, unapplied migration) stands it down now.
 */
const state = vi.hoisted(() => ({
  results: {} as Record<string, { data: unknown; error: unknown }>,
}));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT:${to}`); } }));
vi.mock("@/lib/supabase/config", () => ({ supabaseEnabled: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: (table: string) => {
      let cols = "";
      const b: Record<string, unknown> = {};
      b.select = (c: string) => ((cols = c), b);
      b.eq = () => b;
      b.maybeSingle = async () => state.results[`${table}:${cols}`] ?? { data: null, error: null };
      return b;
    },
  }),
}));
vi.mock("@/components/learning/AskJeffPanel", () => ({ AskJeffPanel: () => null }));
vi.mock("@/components/learning/LearningModeFab", () => ({ LearningModeFab: () => null }));
vi.mock("@/components/system/VersionWatcher", () => ({ VersionWatcher: () => null }));
vi.mock("@/components/layout/Sidebar", () => ({ default: () => null }));
vi.mock("@/components/layout/CommandPalette", () => ({ default: () => null }));

import DashboardLayout from "../layout";
import CommandPalette from "@/components/layout/CommandPalette";

const run = () => (DashboardLayout as unknown as (p: { children: null }) => Promise<unknown>)({ children: null });

beforeEach(() => {
  state.results = {
    "profiles:company_id": { data: { company_id: "c1" }, error: null },
    "profiles:must_change_password": { data: { must_change_password: false }, error: null },
  };
});

describe("dashboard layout gates", () => {
  it("a failed profile read throws; it does not send the user to onboarding", async () => {
    state.results["profiles:company_id"] = { data: null, error: { code: "57014", message: "timeout" } };
    await expect(run()).rejects.toThrow(/profile read failed/);
  });
  it("no company yet still goes to onboarding", async () => {
    state.results["profiles:company_id"] = { data: null, error: null };
    await expect(run()).rejects.toThrow("REDIRECT:/onboarding");
  });
  it("a transient password-gate read failure fails closed", async () => {
    state.results["profiles:must_change_password"] = { data: null, error: { code: "57014", message: "timeout" } };
    await expect(run()).rejects.toThrow(/password-gate read failed/);
  });
  it("the missing column (unapplied 0235) still stands the gate down", async () => {
    state.results["profiles:must_change_password"] = { data: null, error: { code: "42703", message: "column does not exist" } };
    await expect(run()).resolves.toBeTruthy();
  });
  it("a user who must change their password is sent to /set-password", async () => {
    state.results["profiles:must_change_password"] = { data: { must_change_password: true }, error: null };
    await expect(run()).rejects.toThrow("REDIRECT:/set-password");
  });
});

// Does the rendered tree mount this component anywhere? (Walks the element tree the server layout returns.)
const mounts = (node: unknown, type: unknown): boolean => {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((n) => mounts(n, type));
  const el = node as { type?: unknown; props?: { children?: unknown } };
  return el.type === type || mounts(el.props?.children, type);
};

describe("the command palette and a module-locked account (supervisor 2026-12-24)", () => {
  it("is not mounted for a locked account, whose shell cannot open the hub pages it lists", async () => {
    state.results["companies:is_sandbox, access_module"] = { data: { is_sandbox: false, access_module: "remote_sales" }, error: null };
    expect(mounts(await run(), CommandPalette)).toBe(false);
  });
  it("is mounted for a full account, and when the company read fails (fail-open)", async () => {
    state.results["companies:is_sandbox, access_module"] = { data: { is_sandbox: false, access_module: null }, error: null };
    expect(mounts(await run(), CommandPalette)).toBe(true);
    state.results["companies:is_sandbox, access_module"] = { data: null, error: { message: "boom" } };
    expect(mounts(await run(), CommandPalette)).toBe(true);
  });
});
