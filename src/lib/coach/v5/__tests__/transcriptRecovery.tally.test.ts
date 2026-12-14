import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The retry tally IS the budget that stops a paid loop (review 2026-12-14). A failed tally insert was swallowed by a
 * try/catch that never sees a returned Supabase error, so the marker was released with the count never rising. Now an
 * unrecorded retry is not released (fail closed, like the count error).
 */
const h = vi.hoisted(() => ({ tallyFails: false, updates: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/data/salesCoach", () => ({
  getSession: vi.fn(async () => ({ id: "sess1", audioAssetUrl: "asset://a.webm", startedAt: "2026-10-01T10:00:00Z" })),
  getSessionTranscript: vi.fn(async () => [{ speaker: "unknown", text: "hm", seq: 0, source: null }]),
  replaceSessionTranscript: vi.fn(async () => ({ ok: true, count: 0 })),
}));
vi.mock("@/lib/storage/assets", () => ({
  assetUrlToStoragePath: () => "co1/a.webm",
  // A transient failure: the download fails, so the marker is released for a later retry.
  downloadAssetBytes: vi.fn(async () => ({ ok: false, error: "timeout" })),
}));
vi.mock("@/lib/care/voice/elevenlabs", () => ({ transcribeWithDiarization: vi.fn() }));
vi.mock("../autoSpeakerAssign", () => ({ autoAssignAgentCluster: vi.fn() }));
vi.mock("../generateSessionArtifacts", () => ({ generateSessionArtifacts: vi.fn(async () => ({})) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["eq", "is", "not", "limit", "order"]) chain[m] = () => chain;
      chain.select = (cols?: string, opts?: unknown) => (cols === "id" && !opts ? Promise.resolve({ data: [{ id: "sess1" }], error: null }) : chain);
      chain.update = (patch: Record<string, unknown>) => (h.updates.push({ table, ...patch }), chain);
      chain.insert = async () => (table === "events" && h.tallyFails ? { error: { message: "down" } } : { error: null });
      chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null, count: 0 });
      return chain;
    },
  }),
}));

import { recoverSessionTranscript } from "../transcriptRecovery";

const run = () =>
  recoverSessionTranscript({ sessionId: "sess1", companyId: "co1", actorId: "rep1", db: {} as never } as Parameters<
    typeof recoverSessionTranscript
  >[0]);
const released = () => h.updates.some((u) => "auto_recover_attempted_at" in u && u.auto_recover_attempted_at === null);

beforeEach(() => {
  h.updates = [];
  h.tallyFails = false;
});

describe("transcript recovery retry tally", () => {
  it("a recorded retry releases the marker", async () => {
    await run();
    expect(released()).toBe(true);
  });
  it("an unrecorded retry keeps the marker set, so a persistent failure cannot loop", async () => {
    h.tallyFails = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await run();
    expect(released()).toBe(false);
  });
});
