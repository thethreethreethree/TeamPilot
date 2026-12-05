import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Audit H3 (2026-08-22): the pitch derived-table writes must THROW on a Supabase error instead of swallowing it.
 * A swallowed `writePitchAnalysis` error let a pitch reach `complete` with no analysis row — rendered as
 * "Still processing…" forever (error dressed as no-data). These lock the honesty at the data layer.
 */

const state = vi.hoisted(() => ({ result: { error: null } as { error: { message: string } | null }, notified: [] as string[] }));
vi.mock("@/lib/coach/gamification/notify", () => ({ notifyDoorPitchFailed: vi.fn(async ({ pitchId }: { pitchId: string }) => (state.notified.push(pitchId), 1)) }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      upsert: async () => state.result,
      update: () => ({ eq: async () => state.result }),
    }),
  }),
}));

import { writePitchTranscript, writePitchAnalysis, setPitchStatus } from "../doorlog";

beforeEach(() => {
  state.result = { error: null };
  state.notified = [];
});

const TR = { pitchId: "p1", companyId: "co1", repId: "r1", text: "hi", wordCount: 1 };
const AN = {
  pitchId: "p1", companyId: "co1", repId: "r1",
  summary: "s", strengths: [], improvements: [], scores: {}, model: "brain", promptVersion: "v1",
};

describe("doorlog writes — H3 error honesty (never swallow into a false success)", () => {
  it("writePitchTranscript throws when the upsert errors", async () => {
    state.result = { error: { message: "conn reset" } };
    await expect(writePitchTranscript(TR)).rejects.toThrow(/writePitchTranscript failed: conn reset/);
  });

  it("writePitchAnalysis throws when the upsert errors (so 'complete' is never reached without analysis)", async () => {
    state.result = { error: { message: "deadlock" } };
    await expect(writePitchAnalysis(AN)).rejects.toThrow(/writePitchAnalysis failed: deadlock/);
  });

  it("setPitchStatus throws when the update errors", async () => {
    state.result = { error: { message: "timeout" } };
    await expect(setPitchStatus({ pitchId: "p1", status: "complete" })).rejects.toThrow(/setPitchStatus failed: timeout/);
  });

  it("all three RESOLVE (no throw) on success", async () => {
    await expect(writePitchTranscript(TR)).resolves.toBeUndefined();
    await expect(writePitchAnalysis(AN)).resolves.toBeUndefined();
    await expect(setPitchStatus({ pitchId: "p1", status: "analyzing" })).resolves.toBeUndefined();
  });
});

describe("0429: a failed pitch reaches a person", () => {
  it("writing 'failed' sends the failure alert; any other status doesn't", async () => {
    await setPitchStatus({ pitchId: "p1", status: "failed", error: "No speech was detected in this recording." });
    expect(state.notified).toEqual(["p1"]);
    await setPitchStatus({ pitchId: "p2", status: "complete" });
    await setPitchStatus({ pitchId: "p3", status: "transcribing" });
    expect(state.notified).toEqual(["p1"]);
  });
  it("a 'failed' write that didn't land throws and alerts nobody (the pitch isn't failed yet)", async () => {
    state.result = { error: { message: "timeout" } };
    await expect(setPitchStatus({ pitchId: "p1", status: "failed" })).rejects.toThrow(/setPitchStatus failed/);
    expect(state.notified).toEqual([]);
  });
});
