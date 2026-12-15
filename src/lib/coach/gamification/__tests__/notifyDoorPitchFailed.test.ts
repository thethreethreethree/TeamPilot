import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Reliability alerts (0429): a door pitch that failed to process tells the rep and their managers — once each — with a
 * curated reason, never the raw provider error and never the household's name. Never throws.
 */
vi.mock("server-only", () => ({}));
const st = vi.hoisted(() => ({
  pitch: { id: "p1", company_id: "co1", rep_id: "rep", error: 'Processing failed after 5 attempts: ElevenLabs STT failed: 400 {"detail":"x"}', recorded_at: "2026-12-06T10:00:00Z" } as Record<string, unknown> | null,
  inserts: [] as Array<Record<string, unknown>>,
  dup: new Set<string>(),
  throwOnPitch: false,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async () => ({ data: null, error: { code: "PGRST202", message: "missing" } }),
    from: (t: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      if (t === "pitches") q.maybeSingle = async () => {
        if (st.throwOnPitch) throw new Error("boom");
        return { data: st.pitch, error: null };
      };
      if (t === "profiles") {
        q.order = () => q;
        q.range = () => q;
        q.maybeSingle = async () => ({ data: { full_name: "Rae" }, error: null });
        q.then = (res: (v: unknown) => unknown) => res({ data: [{ id: "ceo", role: "CEO", sales_coach_role: null }, { id: "mgr", role: "staff", sales_coach_role: "admin" }, { id: "peer", role: "staff", sales_coach_role: null }, { id: "rep", role: "staff", sales_coach_role: null }], error: null });
      }
      q.insert = async (row: Record<string, unknown>) => {
        const pl = row.payload as { pitch_id?: string; local_date?: string };
        const k = `${row.type}|${row.recipient_id}|${pl.pitch_id ?? pl.local_date}`;
        if (st.dup.has(k)) return { error: { code: "23505", message: "dup" } };
        st.dup.add(k);
        st.inserts.push(row);
        return { error: null };
      };
      return q;
    },
  }),
}));

const { notifyDoorPitchFailed, notifyDoorRecordingLost } = await import("../notify");

beforeEach(() => {
  st.inserts = [];
  st.dup = new Set();
  st.throwOnPitch = false;
  st.pitch = { id: "p1", company_id: "co1", rep_id: "rep", error: 'Processing failed after 5 attempts: ElevenLabs STT failed: 400 {"detail":"x"}', recorded_at: "2026-12-06T10:00:00Z" };
});

describe("notifyDoorPitchFailed", () => {
  it("tells the rep and every manager (not a peer), with a curated reason and no raw error", async () => {
    expect(await notifyDoorPitchFailed({ pitchId: "p1" })).toBe(3);
    expect(st.inserts.map((r) => [r.recipient_id, (r.payload as { role: string }).role])).toEqual([["rep", "rep"], ["ceo", "manager"], ["mgr", "manager"]]);
    const p = st.inserts[0]!.payload as Record<string, unknown>;
    expect(p).toMatchObject({ pitch_id: "p1", agent_name: "Rae", reason: "This pitch couldn't be analyzed. The fault is on our side, not your pitch." });
    expect(JSON.stringify(st.inserts)).not.toMatch(/ElevenLabs|400|detail/);
    expect(st.inserts.every((r) => r.type === "door_pitch_failed" && r.session_id === null && r.agent_id === "rep")).toBe(true);
  });
  it("a curated reason passes through as written", async () => {
    st.pitch = { ...st.pitch!, error: "No speech was detected in this recording." };
    await notifyDoorPitchFailed({ pitchId: "p1" });
    expect((st.inserts[0]!.payload as { reason: string }).reason).toMatch(/^No speech was detected/);
  });
  it("once per pitch per person: a second failed write sends nothing more", async () => {
    await notifyDoorPitchFailed({ pitchId: "p1" });
    expect(await notifyDoorPitchFailed({ pitchId: "p1" })).toBe(0);
    expect(st.inserts).toHaveLength(3);
  });
  it("never throws: a missing pitch or a failed read sends nothing", async () => {
    st.pitch = null;
    expect(await notifyDoorPitchFailed({ pitchId: "p1" })).toBe(0);
    st.throwOnPitch = true;
    await expect(notifyDoorPitchFailed({ pitchId: "p1" })).resolves.toBe(0);
  });
});

describe("notifyDoorRecordingLost (0430)", () => {
  it("tells the rep and every manager once per rep per day; a second loss the same day sends nothing more", async () => {
    // The mock's dedupe key is recipient|pitch_id; a lost-recording alert has no pitch_id, so key the test on the day.
    expect(await notifyDoorRecordingLost({ companyId: "co1", repId: "rep", localDate: "2026-11-02" })).toBe(3);
    expect(st.inserts.map((r) => [r.recipient_id, r.type, (r.payload as { local_date: string; role: string }).local_date, (r.payload as { role: string }).role])).toEqual([
      ["rep", "door_recording_lost", "2026-11-02", "rep"],
      ["ceo", "door_recording_lost", "2026-11-02", "manager"],
      ["mgr", "door_recording_lost", "2026-11-02", "manager"],
    ]);
    expect(await notifyDoorRecordingLost({ companyId: "co1", repId: "rep", localDate: "2026-11-02" })).toBe(0);
  });
});
