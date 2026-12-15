import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * Audit 2026-12-15: touchVisitorPresence ignored the upsert's returned error (supabase-js returns it, never throws), so
 * a refused write was silent, the shape of the 2026-07-24 empty Live Monitor. It now logs, and still never throws.
 */
const upsert = vi.fn();
const hbEq = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ upsert }) }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: () => ({ update: () => ({ eq: hbEq }) }) }) }));

import { touchAgentHeartbeat, touchVisitorPresence } from "../care";

afterEach(() => vi.restoreAllMocks());

describe("touchVisitorPresence", () => {
  it("logs a refused write and does not throw to the widget", async () => {
    upsert.mockResolvedValue({ error: { message: "permission denied" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(touchVisitorPresence({ companyId: "c1", visitorId: "v1", page: "/", conversationId: null })).resolves.toBeUndefined();
    expect(log.mock.calls.some((c) => String(c[0]).includes("visitor presence not saved") && String(c[0]).includes("permission denied"))).toBe(true);
  });

  it("logs nothing when the write lands", async () => {
    upsert.mockResolvedValue({ error: null });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await touchVisitorPresence({ companyId: "c1", visitorId: "v1", page: "/", conversationId: null });
    expect(log).not.toHaveBeenCalled();
  });
});

describe("touchAgentHeartbeat", () => {
  it("logs a refused heartbeat, which would leave the agent looking offline to routing", async () => {
    hbEq.mockResolvedValue({ error: { message: "permission denied" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await touchAgentHeartbeat("a1");
    expect(log.mock.calls.some((c) => String(c[0]).includes("agent heartbeat not saved"))).toBe(true);
  });
});
