import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markAudioRemoved } from "../audioRemovedMark";

/** Cross-exam round 66 (0610): the one writer of coaching_sessions.audio_removed_at. */
const fake = (error: { message: string; code?: string } | null) => {
  const seen: unknown[] = [];
  const db = {
    from: (t: string) => ({
      update: (v: unknown) => ({
        eq: (c1: string, v1: string) => ({
          eq: async (c2: string, v2: string) => { seen.push([t, v, c1, v1, c2, v2]); return { error }; },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { db, seen };
};

describe("markAudioRemoved", () => {
  it("sets the time on this call, pinned to its company", async () => {
    const { db, seen } = fake(null);
    const now = new Date("2027-01-01T20:00:00.000Z");
    expect(await markAudioRemoved(db, "co1", "s1", now)).toEqual({ ok: true });
    expect(seen).toEqual([["coaching_sessions", { audio_removed_at: "2027-01-01T20:00:00.000Z" }, "id", "s1", "company_id", "co1"]]);
  });
  it("before 0610 is applied (the column is missing), the removal goes ahead, marked as skipped", async () => {
    const { db } = fake({ code: "42703", message: 'column "audio_removed_at" does not exist' });
    expect(await markAudioRemoved(db, "co1", "s1")).toEqual({ ok: true, skipped: true });
  });
  it("any other failure is a failure, with its message", async () => {
    const { db } = fake({ code: "57014", message: "statement timeout" });
    expect(await markAudioRemoved(db, "co1", "s1")).toEqual({ ok: false, message: "statement timeout" });
    const other = fake({ code: "42703", message: 'column "other_col" does not exist' });
    expect((await markAudioRemoved(other.db, "co1", "s1")).ok).toBe(false);
  });
});
