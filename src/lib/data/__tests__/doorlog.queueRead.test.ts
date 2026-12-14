import { describe, it, expect, vi } from "vitest";
import { makeSupabaseClient } from "./_supabaseMock";

/**
 * A failed pitch-queue read is not an empty queue (review 2026-12-14). The cron runs the paid old-pitch backfill only
 * when no new pitch was processed, so an empty answer on a fault spent ahead of the pitches still waiting.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createAdminClient } from "@/lib/supabase/admin";
import { claimPitchesToProcess } from "../doorlog";

describe("claimPitchesToProcess", () => {
  it("returns the due pitches", async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeSupabaseClient({ pitches: { data: [{ id: "p1" }] } }, []) as never);
    expect(await claimPitchesToProcess(5)).toEqual([{ id: "p1" }]);
  });
  it("a failed read throws, never an empty queue", async () => {
    vi.mocked(createAdminClient).mockReturnValue(makeSupabaseClient({ pitches: { data: null, error: { message: "db down" } } }, []) as never);
    await expect(claimPitchesToProcess(5)).rejects.toThrow(/pitch queue read failed/);
  });
});
