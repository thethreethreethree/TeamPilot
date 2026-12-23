// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";

/**
 * useRemoteLeadState decides where a Remote Sales visitor lands and which tabs they get. A role it cannot read must
 * resolve ("unknown"), never stay null (the tab bar waits on it, C5) and never read as leading (that moved a rep to the
 * manager board, C4). Cross-examination 2026-12-24.
 */
const sb = vi.hoisted(() => ({ getUser: vi.fn(), profile: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth: { getUser: sb.getUser },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: sb.profile }) }) }),
  }),
}));

import { useRemoteLeadState } from "../useCurrentUserRole";

afterEach(() => {
  cleanup();
  sb.getUser.mockReset();
  sb.profile.mockReset();
});

describe("useRemoteLeadState", () => {
  it("a manager leads; a rep does not", async () => {
    sb.getUser.mockResolvedValue({ data: { user: { id: "u" } } });
    sb.profile.mockResolvedValue({ data: { role: "Member", sales_coach_role: "admin" }, error: null });
    const m = renderHook(() => useRemoteLeadState());
    await waitFor(() => expect(m.result.current).toBe(true));
    cleanup();
    sb.profile.mockResolvedValue({ data: { role: "Member", sales_coach_role: "staff" }, error: null });
    const r = renderHook(() => useRemoteLeadState());
    await waitFor(() => expect(r.result.current).toBe(false));
  });
  it("no user, a failed read, or a thrown call answers unknown, never true and never stuck loading", async () => {
    sb.getUser.mockResolvedValue({ data: { user: null } });
    const a = renderHook(() => useRemoteLeadState());
    await waitFor(() => expect(a.result.current).toBe("unknown"));
    cleanup();
    sb.getUser.mockResolvedValue({ data: { user: { id: "u" } } });
    sb.profile.mockResolvedValue({ data: null, error: { message: "boom" } });
    const b = renderHook(() => useRemoteLeadState());
    await waitFor(() => expect(b.result.current).toBe("unknown"));
    cleanup();
    sb.getUser.mockRejectedValue(new Error("network"));
    const c = renderHook(() => useRemoteLeadState());
    await waitFor(() => expect(c.result.current).toBe("unknown"));
  });
});
