import { describe, it, expect, vi, beforeEach } from "vitest";

/** Voice practice allowance (0538, D9): the one verdict every voice route consumes. A spend gate: a read it can't make
 *  refuses voice, never reads as "off" or as minutes left. */
const st: { setting: { data: unknown; error: unknown }; usage: { data: unknown; error: unknown }; usageCalled: boolean } = {
  setting: { data: [], error: null },
  usage: { data: [], error: null },
  usageCalled: false,
};
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const b: Record<string, unknown> = { select: () => b, eq: () => b, order: () => b, limit: () => Promise.resolve(st.setting) };
      return b;
    },
    rpc: () => {
      st.usageCalled = true;
      return Promise.resolve(st.usage);
    },
  }),
}));
import { voicePracticeAllowance, voiceRefusal, parseCap, monthStartUtc } from "../voicePractice";

const row = (m: number | null) => ({ data: [{ minutes_per_month: m, created_at: "2026-12-01T00:00:00Z" }], error: null });
beforeEach(() => {
  st.setting = { data: [], error: null };
  st.usage = { data: [], error: null };
  st.usageCalled = false;
});

describe("voicePracticeAllowance", () => {
  it("no setting: off, and usage is not read", async () => {
    expect(await voicePracticeAllowance("c1")).toMatchObject({ state: "off", capMinutes: null });
    expect(st.usageCalled).toBe(false);
  });
  it("turned off (latest row has no minutes): off", async () => {
    st.setting = row(null);
    expect((await voicePracticeAllowance("c1")).state).toBe("off");
  });
  it("minutes left: ok, counting only the two voice engines", async () => {
    st.setting = row(10);
    st.usage = { data: [{ engine: "roleplay_voice_stt", audio_seconds: "240" }, { engine: "roleplay_voice_tts", audio_seconds: 300 }, { engine: "stt_batch", audio_seconds: 99999 }], error: null };
    expect(await voicePracticeAllowance("c1")).toMatchObject({ state: "ok", capMinutes: 10, usedSeconds: 540 });
  });
  it("minutes spent: used_up", async () => {
    st.setting = row(10);
    st.usage = { data: [{ engine: "roleplay_voice_stt", audio_seconds: 400 }, { engine: "roleplay_voice_tts", audio_seconds: 200 }], error: null };
    expect((await voicePracticeAllowance("c1")).state).toBe("used_up");
  });
  it("the setting can't be read: unknown", async () => {
    st.setting = { data: null, error: { code: "57014", message: "timeout" } };
    expect((await voicePracticeAllowance("c1")).state).toBe("unknown");
  });
  it("the usage can't be read: unknown, not minutes left", async () => {
    st.setting = row(10);
    st.usage = { data: null, error: { code: "57014", message: "timeout" } };
    expect((await voicePracticeAllowance("c1")).state).toBe("unknown");
  });
  it("migration not applied: off, and says so", async () => {
    st.setting = { data: null, error: { code: "PGRST205", message: "missing" } };
    expect(await voicePracticeAllowance("c1")).toMatchObject({ state: "off", notReady: expect.stringMatching(/on this account yet/) });
  });
});

describe("voiceRefusal", () => {
  it("only ok runs", () => {
    expect(voiceRefusal({ state: "ok", capMinutes: 5, usedSeconds: 0, setAt: null })).toBeNull();
    expect(voiceRefusal({ state: "off", capMinutes: null, usedSeconds: 0, setAt: null })?.status).toBe(403);
    expect(voiceRefusal({ state: "used_up", capMinutes: 5, usedSeconds: 300, setAt: null })?.status).toBe(429);
    expect(voiceRefusal({ state: "unknown" })?.status).toBe(503);
  });
});

describe("parseCap and the month", () => {
  it("takes whole minutes in range only", () => {
    expect(parseCap(60)).toBe(60);
    expect(parseCap("120")).toBe(120);
    expect(parseCap(0)).toBeNull();
    expect(parseCap(1.5)).toBeNull();
    expect(parseCap(100001)).toBeNull();
    expect(parseCap(null)).toBeNull();
    expect(parseCap("")).toBeNull();
  });
  it("counts from the first of the UTC month", () => {
    expect(monthStartUtc(new Date("2026-12-15T03:00:00Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});
