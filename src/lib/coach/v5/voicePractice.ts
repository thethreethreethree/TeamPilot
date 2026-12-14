import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Voice practice allowance (0538; open decision D9, founder picker 2026-12-15 "Build, capped"; Gong C-ENAB-15).
 *
 * The one place that decides whether a voice role-play turn may run (§2.2: every caller branches on `state`, none
 * re-derives it). A company admin sets minutes per month; the minutes used are the ledger rows every voice turn writes
 * (ai_usage, engines below), summed for the current UTC month by rss_ai_usage_by_month (0403).
 *
 *   off      — no cap set, or set to off: no minutes were decided, so none are spent.
 *   ok       — minutes remain this month.
 *   used_up  — this month's minutes are spent.
 *   unknown  — the setting or the usage could not be read. Voice is refused (a spend gate fails closed); text practice
 *              is untouched. Never read as "off": the screen says it could not check.
 */
export const VOICE_ENGINE_LISTEN = "roleplay_voice_stt";
export const VOICE_ENGINE_SPEAK = "roleplay_voice_tts";
export const VOICE_ENGINES: readonly string[] = [VOICE_ENGINE_LISTEN, VOICE_ENGINE_SPEAK];
export const CAP_MIN = 1;
export const CAP_MAX = 100_000;
/** The audio format the prospect's voice is asked for; its fixed bitrate turns a byte count into seconds (meterSpeech). */
export { TTS_FORMAT as SPEAK_FORMAT, TTS_BYTES_PER_SECOND as SPEAK_BYTES_PER_SECOND } from "@/lib/care/voice/meterSpeech";

export type VoiceAllowance =
  | { state: "off" | "ok" | "used_up"; capMinutes: number | null; usedSeconds: number; setAt: string | null; notReady?: string }
  | { state: "unknown" };

const MISSING = new Set(["PGRST205", "42P01"]);
export const NOT_APPLIED = "Voice practice is waiting on database migration 0538.";

export const monthStartUtc = (now: Date): Date => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** A cap from a request: a whole number in range, else null. */
export function parseCap(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n >= CAP_MIN && n <= CAP_MAX ? n : null;
}

export async function voicePracticeAllowance(companyId: string, now: Date = new Date()): Promise<VoiceAllowance> {
  const admin = createAdminClient();
  const setting = await admin
    .from("company_voice_practice_settings")
    .select("minutes_per_month, created_at")
    .eq("company_id", companyId)
    .order("id", { ascending: false })
    .limit(1);
  if (setting.error) {
    if (MISSING.has(String(setting.error.code))) return { state: "off", capMinutes: null, usedSeconds: 0, setAt: null, notReady: NOT_APPLIED };
    console.error(`[voice-practice] setting read failed company=${companyId}: ${setting.error.message}`);
    return { state: "unknown" };
  }
  const row = (setting.data ?? [])[0] as { minutes_per_month: number | null; created_at: string } | undefined;
  const capMinutes = row?.minutes_per_month ?? null;
  const setAt = row?.created_at ?? null;
  if (capMinutes === null) return { state: "off", capMinutes: null, usedSeconds: 0, setAt };

  const usage = await admin.rpc("rss_ai_usage_by_month", { p_company: companyId, p_from: monthStartUtc(now).toISOString() });
  if (usage.error) {
    console.error(`[voice-practice] usage read failed company=${companyId}: ${usage.error.message}`);
    return { state: "unknown" };
  }
  const usedSeconds = ((usage.data ?? []) as Array<{ engine: string; audio_seconds: number | string | null }>)
    .filter((r) => VOICE_ENGINES.includes(r.engine))
    .reduce((s, r) => s + (Number(r.audio_seconds) || 0), 0);
  return { state: usedSeconds >= capMinutes * 60 ? "used_up" : "ok", capMinutes, usedSeconds, setAt };
}

/** What the rep is told when voice can't run; null when it can. */
export function voiceRefusal(a: VoiceAllowance): { status: number; error: string } | null {
  if (a.state === "ok") return null;
  if (a.state === "unknown") return { status: 503, error: "Couldn't check this month's voice practice minutes. Type your lines, or try again." };
  if (a.state === "used_up") return { status: 429, error: "This month's voice practice minutes are used up. Type your lines; voice comes back next month, or when an admin raises the limit." };
  return { status: 403, error: a.notReady ?? "Voice practice is off for your company. A company admin can turn it on under Protection." };
}
