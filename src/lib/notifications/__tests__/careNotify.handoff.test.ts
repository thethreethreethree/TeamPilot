import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * notifyManagersOfHandoff — founder decision 2026-12-10: when the AI hands a conversation to a human and no agent
 * is assigned, push the company's managers (active members with an ADMIN_ROLES role). An explicit
 * care_notify_customer_reply=false opts a manager out. Never throws.
 */
const state = vi.hoisted(() => ({
  conv: null as { company_id: string; assigned_agent_id: string | null; customer_id: string | null } | null,
  managers: [] as { id: string; care_notify_customer_reply: boolean | null }[],
  managersErr: null as unknown,
  profileFilters: [] as [string, unknown][],
  customer: null as { name: string | null } | null,
  push: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (k: string, v: unknown) => { if (t === "profiles") state.profileFilters.push([k, v]); return b; };
      b.in = (k: string, v: unknown) => { if (t === "profiles") state.profileFilters.push([k, v]); return b; };
      b.order = async () => ({ data: state.managers, error: state.managersErr });
      b.maybeSingle = async () => ({ data: t === "support_conversations" ? state.conv : state.customer, error: null });
      return b;
    },
  }),
}));
vi.mock("../sender", () => ({ sendPushToUsers: (...a: unknown[]) => state.push(...a) }));

const { notifyManagersOfHandoff } = await import("../careNotify");

beforeEach(() => {
  state.conv = { company_id: "co1", assigned_agent_id: null, customer_id: null };
  state.managers = [];
  state.managersErr = null;
  state.profileFilters = [];
  state.customer = null;
  state.push.mockReset();
});

describe("notifyManagersOfHandoff", () => {
  it("pushes every active manager of the company, linking to the conversation", async () => {
    state.managers = [{ id: "m1", care_notify_customer_reply: null }, { id: "m2", care_notify_customer_reply: true }];
    state.conv!.customer_id = "cust1";
    state.customer = { name: "Dana" };
    await notifyManagersOfHandoff({ conversationId: "conv1" });
    expect(state.push).toHaveBeenCalledTimes(1);
    const arg = state.push.mock.calls[0]![0];
    expect(arg.userIds).toEqual(["m1", "m2"]);
    expect(arg.payload.title).toBe("Dana is waiting for a teammate");
    expect(arg.payload.url).toBe("/dashboard/care/conversations/conv1");
    expect(state.profileFilters).toEqual(
      expect.arrayContaining([["company_id", "co1"], ["status", "active"], ["role", ["CEO", "CFO", "COO", "admin"]]]),
    );
  });

  it("skips a manager who turned the switch off", async () => {
    state.managers = [{ id: "m1", care_notify_customer_reply: false }, { id: "m2", care_notify_customer_reply: null }];
    await notifyManagersOfHandoff({ conversationId: "conv1" });
    expect(state.push.mock.calls[0]![0].userIds).toEqual(["m2"]);
  });

  it("does nothing when an agent is assigned — the agent owns it", async () => {
    state.conv!.assigned_agent_id = "agent1";
    state.managers = [{ id: "m1", care_notify_customer_reply: null }];
    await notifyManagersOfHandoff({ conversationId: "conv1" });
    expect(state.push).not.toHaveBeenCalled();
  });

  it("does nothing when every manager opted out", async () => {
    state.managers = [{ id: "m1", care_notify_customer_reply: false }];
    await notifyManagersOfHandoff({ conversationId: "conv1" });
    expect(state.push).not.toHaveBeenCalled();
  });

  it("never throws on a failed read", async () => {
    state.managersErr = { message: "boom" };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(notifyManagersOfHandoff({ conversationId: "conv1" })).resolves.toBeUndefined();
    expect(state.push).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
