// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";

// Demo mode has no role to read. The hook answers "unknown" at once, so the Remote Sales address opens the rep's page
// instead of waiting on a role that never arrives (cross-examination round 2, 2026-12-24).
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: false, createClient: () => { throw new Error("no client in demo"); } }));

import { useRemoteLeadState } from "../useCurrentUserRole";

describe("useRemoteLeadState in demo mode", () => {
  it("is unknown on the first render, never null", () => {
    const { result } = renderHook(() => useRemoteLeadState());
    expect(result.current).toBe("unknown");
  });
});
