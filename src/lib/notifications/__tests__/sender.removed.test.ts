import { describe, it, expect, vi, beforeEach } from "vitest";

// sendPushToUsers never reaches a removed member's device (2026-12-10); if it can't tell who is removed, it sends
// nothing. Pushes carry content (chat previews), and the chat fan-out picks recipients from past authors.
const state = vi.hoisted(() => ({
  removed: [] as { id: string }[],
  removedErr: null as unknown,
  subsFor: [] as string[],
  send: vi.fn(async () => ({})),
}));
vi.mock("server-only", () => ({}));
vi.mock("web-push", () => ({ default: { setVapidDetails: () => {}, sendNotification: state.send } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      let ids: string[] = [];
      b.select = () => b;
      b.in = (_k: string, v: string[]) => { ids = v; return b; };
      b.eq = async () =>
        t === "profiles"
          ? { data: state.removed, error: state.removedErr }
          : (state.subsFor = ids, { data: ids.map((id) => ({ id: `sub-${id}`, endpoint: `https://push/${id}`, p256dh: "k", auth: "a" })), error: null });
      return b;
    },
  }),
}));

process.env.VAPID_SUBJECT = "mailto:test@example.com";
process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub";
process.env.VAPID_PRIVATE_KEY = "priv";
const { sendPushToUsers } = await import("../sender");
const payload = { title: "t", body: "b", url: "/x", tag: "x" };

beforeEach(() => { state.removed = []; state.removedErr = null; state.subsFor = []; state.send.mockClear(); });

describe("sendPushToUsers — removed members", () => {
  it("sends to active members only", async () => {
    state.removed = [{ id: "gone" }];
    const r = await sendPushToUsers({ userIds: ["a", "gone", "b"], payload });
    expect(state.subsFor).toEqual(["a", "b"]);
    expect(state.send).toHaveBeenCalledTimes(2);
    expect(r.sent).toBe(2);
  });

  it("sends nothing when every recipient is removed", async () => {
    state.removed = [{ id: "gone" }];
    const r = await sendPushToUsers({ userIds: ["gone"], payload });
    expect(state.send).not.toHaveBeenCalled();
    expect(r).toEqual({ sent: 0, failed: 0, skipped: 1 });
  });

  it("sends nothing when who is removed can't be read", async () => {
    state.removedErr = { message: "down" };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await sendPushToUsers({ userIds: ["a"], payload });
    expect(state.send).not.toHaveBeenCalled();
    expect(r.skipped).toBe(1);
    warn.mockRestore();
  });
});
