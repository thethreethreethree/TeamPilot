import { describe, it, expect, vi } from "vitest";

// The route's module pulls in the server Supabase client and next/server; only its maxDuration export is read here.
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { maxDuration } from "@/app/api/coach/sales-session/[id]/transcript-edit/route";
import { TRANSCRIPT_EDIT_MAX_S } from "../transcriptEditBudget";

/**
 * Review round 43: SessionTranscript holds "Refresh again anyway" after a lost notes refresh until the transcript-edit
 * route's maxDuration (plus a margin) has passed. The client keeps its own copy of that number, so this fails the
 * moment the route's budget changes and the copy does not (CLAUDE.md §2.2).
 */
describe("the lost-refresh window", () => {
  it("is the transcript-edit route's own maxDuration", () => {
    expect(typeof maxDuration).toBe("number");
    expect(TRANSCRIPT_EDIT_MAX_S).toBe(maxDuration);
  });
});
