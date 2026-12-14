import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api/constantTime", () => ({ constantTimeEqual: (a: string, b: string) => a === b }));
const selectChain = { eq: () => selectChain, lt: () => selectChain, order: () => selectChain, limit: vi.fn(), maybeSingle: vi.fn(async () => ({ data: { context: "phone", audio_asset_url: "a.webm" as string | null }, error: null })) };
const updateChain = { in: () => updateChain, eq: () => updateChain, select: vi.fn() };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => selectChain, update: () => updateChain }) }),
}));
vi.mock("@/lib/coach/v5/stitchSessionAudio", () => ({ stitchSessionAudio: vi.fn() }));
vi.mock("@/lib/coach/remote/session/failures", () => ({ recordSessionFailure: vi.fn(async () => undefined) }));
import { recordSessionFailure } from "@/lib/coach/remote/session/failures";

import { stitchSessionAudio } from "@/lib/coach/v5/stitchSessionAudio";
import { GET } from "../route";
const req = (auth?: string) => ({ headers: { get: (k: string) => (k === "authorization" ? auth ?? null : null) } }) as unknown as Parameters<typeof GET>[0];

beforeEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe("GET /api/coach/sales-session/auto-close-stale-cron", () => {
  it("503 when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(req("Bearer x"))).status).toBe(503);
  });
  it("401 on a wrong/absent Bearer", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await GET(req("Bearer nope"))).status).toBe(401);
    expect((await GET(req(undefined))).status).toBe(401);
  });
  it("closes stale active sessions and reports the count (+ bounded flag)", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    selectChain.limit.mockResolvedValue({ data: [{ id: "a" }, { id: "b" }], error: null });
    updateChain.select.mockResolvedValue({ data: [{ id: "a" }, { id: "b" }], error: null });
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.closed).toBe(2);
    expect(j.bounded).toBe(false);
  });
  it("closes only as many as it can stitch (25) and says more are waiting (cron review 2026-12-14)", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const rows = Array.from({ length: 26 }, (_, i) => ({ id: `s${i}`, company_id: "co1" }));
    selectChain.limit.mockResolvedValue({ data: rows, error: null });
    let closedIds: string[] = [];
    updateChain.in = ((_c: string, ids: string[]) => ((closedIds = ids), updateChain)) as typeof updateChain.in;
    updateChain.select.mockImplementation(async () => ({ data: closedIds.map((id) => ({ id })), error: null }));
    (stitchSessionAudio as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ stitched: true });
    const j = await (await GET(req("Bearer s3cret"))).json();
    expect(closedIds).toHaveLength(25);
    expect(stitchSessionAudio).toHaveBeenCalledTimes(25);
    expect(j.bounded).toBe(true);
  });
  it("no stale sessions → closes 0 without an update call", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    selectChain.limit.mockResolvedValue({ data: [], error: null });
    const j = await (await GET(req("Bearer s3cret"))).json();
    expect(j.closed).toBe(0);
    expect(updateChain.select).not.toHaveBeenCalled();
  });
  it("stitches each closed session's audio chunks (never-Stopped recording recovery, 2026-08-21)", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    // company_id is needed to build the chunk path; the cron pins it per session from the initial select.
    selectChain.limit.mockResolvedValue({ data: [{ id: "a", company_id: "co1" }, { id: "b", company_id: "co2" }], error: null });
    updateChain.select.mockResolvedValue({ data: [{ id: "a" }, { id: "b" }], error: null });
    (stitchSessionAudio as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ stitched: true });
    const j = await (await GET(req("Bearer s3cret"))).json();
    expect(j.closed).toBe(2);
    expect(stitchSessionAudio).toHaveBeenCalledTimes(2);
    expect(stitchSessionAudio).toHaveBeenCalledWith({ companyId: "co1", sessionId: "a" });
    expect(stitchSessionAudio).toHaveBeenCalledWith({ companyId: "co2", sessionId: "b" });
    expect(j.stitched).toBe(2);
  });
  it("a closed call still without a recording after the stitch is recorded as No audio (Phase 15a follow-up)", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    selectChain.limit.mockResolvedValue({ data: [{ id: "a", company_id: "co1" }, { id: "b", company_id: "co1" }], error: null });
    updateChain.select.mockResolvedValue({ data: [{ id: "a" }, { id: "b" }], error: null });
    (stitchSessionAudio as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ stitched: false });
    selectChain.maybeSingle
      .mockResolvedValueOnce({ data: { context: "phone", audio_asset_url: null }, error: null })
      .mockResolvedValueOnce({ data: { context: "video", audio_asset_url: "has.webm" }, error: null });
    await GET(req("Bearer s3cret"));
    expect(recordSessionFailure).toHaveBeenCalledTimes(1);
    expect(recordSessionFailure).toHaveBeenCalledWith({ sessionId: "a", companyId: "co1", context: "phone", reason: "NO_AUDIO" });
  });
  it("a stitch that threw leaves the session active for the next run — not closed, nothing recorded (review 2026-12-14)", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const recent = new Date(Date.now() - 8 * 3600_000).toISOString();
    selectChain.limit.mockResolvedValue({ data: [{ id: "a", company_id: "co1", started_at: recent }, { id: "b", company_id: "co1", started_at: recent }], error: null });
    let closedIds: string[] = [];
    updateChain.in = ((_c: string, ids: string[]) => ((closedIds = ids), updateChain)) as typeof updateChain.in;
    updateChain.select.mockImplementation(async () => ({ data: closedIds.map((id) => ({ id })), error: null }));
    (stitchSessionAudio as unknown as ReturnType<typeof vi.fn>).mockImplementation(async ({ sessionId }: { sessionId: string }) => {
      if (sessionId === "a") throw new Error("storage down");
      return { stitched: true };
    });
    const j = await (await GET(req("Bearer s3cret"))).json();
    expect(closedIds).toEqual(["b"]);
    expect(j.held).toBe(1);
    expect(recordSessionFailure).not.toHaveBeenCalledWith(expect.objectContaining({ sessionId: "a" }));
  });
  it("a stitch still failing past 72 hours is closed anyway, with no No-audio row", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    const old = new Date(Date.now() - 80 * 3600_000).toISOString();
    selectChain.limit.mockResolvedValue({ data: [{ id: "a", company_id: "co1", started_at: old }], error: null });
    let closedIds: string[] = [];
    updateChain.in = ((_c: string, ids: string[]) => ((closedIds = ids), updateChain)) as typeof updateChain.in;
    updateChain.select.mockImplementation(async () => ({ data: closedIds.map((id) => ({ id })), error: null }));
    selectChain.maybeSingle.mockResolvedValue({ data: { context: "phone", audio_asset_url: null }, error: null });
    (stitchSessionAudio as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("storage down"));
    const j = await (await GET(req("Bearer s3cret"))).json();
    expect(closedIds).toEqual(["a"]);
    expect(j.held).toBe(0);
    expect(recordSessionFailure).not.toHaveBeenCalled();
  });
});

describe("auto-close batch size (2026-12-10)", () => {
  it("reads at most 300 stale calls a run: their ids go in ONE update request, which fails past ~390 uuids", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    selectChain.limit.mockResolvedValue({ data: [], error: null });
    await GET(req("Bearer s3cret"));
    const n = selectChain.limit.mock.calls[0]?.[0] as number;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(300);
  });
});
