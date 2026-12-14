import { describe, it, expect, vi } from "vitest";

/**
 * The "already stitched?" list (review 2026-12-14): a failed list read as not stitched, so a retry after the chunks
 * were cleaned up found none, and the worker marks "no chunks" as a terminal "No audio was captured" on a pitch whose
 * recording exists. A failed list is now a retryable failure that names the list, never "no chunks".
 */
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: {
      from: () => ({
        list: async () => ({ data: null, error: { message: "timeout" } }),
      }),
    },
  }),
}));

import { stitchPitchAudio } from "../pitchAudioChunks";

describe("stitchPitchAudio — a failed existing-recording list", () => {
  it("is not ok, and its reason is not the terminal no-chunks reason", async () => {
    const r = await stitchPitchAudio({ companyId: "co-1", recordingId: "abcd1234-5678-90ab-cdef-1234567890ab" });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/list existing/);
    expect(r.reason).not.toMatch(/no chunks|no readable/i);
  });
});
