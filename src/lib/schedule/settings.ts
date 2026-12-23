import type { createClient } from "@/lib/supabase/server";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";

type SbClient = Awaited<ReturnType<typeof createClient>>;

/** A company's schedule date-math settings (RQ4 / RQ7). Defaults preserve the pre-0224 behavior. */
export interface ScheduleSettings {
  /** IANA timezone name for "today"; 'UTC' is the default. */
  timezone: string;
  /** Day the workweek starts, JS convention 0=Sun..6=Sat; 1 (Monday) is the default. */
  workweekStart: number;
  /** Custom title for the printed/downloaded schedule (0234). null = fall back to the company name. */
  scheduleName: string | null;
}

export const DEFAULT_SCHEDULE_SETTINGS: ScheduleSettings = { timezone: "UTC", workweekStart: 1, scheduleName: null };

/** Trim + cap a custom schedule name; blank → null (so the export falls back to the company name). */
export const normalizeScheduleName = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  return t ? t.slice(0, 60) : null;
};

const NAMED_TZ = /^[A-Za-z][A-Za-z0-9_+/-]*$/;
export const isValidTz = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || !tz) return false;
  // A named zone only (2026-12-24 cross-examination): Intl also takes offsets like "+05:30", which Postgres's
  // AT TIME ZONE reads with the sign flipped (POSIX) and forms like "+0530" it rejects outright, so the app's day and
  // the database's day (0583's fin_company_today) would disagree by hours or the read would fail. Named zones start
  // with a letter; 80 is the settings route's cap. None of the 27 production companies held another form (probe).
  if (tz.length > 80 || !NAMED_TZ.test(tz)) return false;
  try {
    // Intl throws RangeError on an unknown IANA zone — reject it rather than crash the date math downstream.
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/**
 * True when the database refused a company time zone: 0587's companies_check_timezone raises 22023 with this message
 * (the message is matched too, since Postgres raises 22023 for other bad parameters). isValidTz runs
 * first, so this is a zone the browser's Intl knows and the database's zone list does not (the two lists update on
 * different schedules). It is the caller's mistake to fix, so routes answer 400 with TZ_REFUSED_TEXT, not a 500.
 */
export const isRefusedTimezone = (error: { code?: string; message?: string } | null | undefined): boolean =>
  error?.code === "22023" && /^Not a valid time zone/.test(error.message ?? "");
export const TZ_REFUSED_TEXT = "The server doesn't know that time zone. Choose another named zone, such as America/New_York.";

/**
 * Read a company's schedule settings (timezone + workweek-start). Migration-coupled: if the 0224 columns are
 * not applied yet, the select errors with a missing-column code — we detect THAT specifically and fall back
 * to the defaults (never assert the migration is applied). Any other error also falls back to defaults with a
 * log, because date math must not crash a schedule read over a settings lookup. An out-of-range or unknown
 * value is coerced to its default (defensive — the column has a CHECK, but a fallback path must be total).
 */
export async function getScheduleSettings(
  sb: SbClient,
  companyId: string,
  // strict: the settings screen, where the values read are shown and saved back. A real read failure THROWS there
  // instead of showing the defaults as the company's settings, which a save would then write over the real ones
  // (review 2026-12-14). Schedule reads keep the fallback.
  opts: { strict?: boolean } = {},
): Promise<ScheduleSettings> {
  let data: unknown = null;
  let error: { message?: string; code?: string } | null = null;
  try {
    ({ data, error } = await sb
      .from("companies")
      .select("timezone, workweek_start, schedule_name")
      .eq("id", companyId)
      .maybeSingle());
  } catch (e) {
    // A settings lookup must NEVER break a schedule read — fall back to defaults on any thrown error.
    if (opts.strict) throw e;
    console.error("[schedule/settings] read threw, using defaults:", e instanceof Error ? e.message : e);
    return DEFAULT_SCHEDULE_SETTINGS;
  }

  if (error) {
    // Migration-coupled: any of the 0224/0234 columns missing → the whole select errors; detect THOSE
    // specifically and fall back to defaults quietly (never assert the migration is applied — A34).
    const known = isMissingColumnError(error, "timezone") || isMissingColumnError(error, "workweek_start") || isMissingColumnError(error, "schedule_name");
    if (!known && opts.strict) throw new Error(`schedule settings read failed: ${error.message}`);
    if (!known) console.error("[schedule/settings] read failed, using defaults:", error.message);
    return DEFAULT_SCHEDULE_SETTINGS;
  }

  const row = (data ?? {}) as { timezone?: unknown; workweek_start?: unknown; schedule_name?: unknown };
  const timezone = isValidTz(row.timezone) ? row.timezone : DEFAULT_SCHEDULE_SETTINGS.timezone;
  const wkRaw = typeof row.workweek_start === "number" ? row.workweek_start : DEFAULT_SCHEDULE_SETTINGS.workweekStart;
  const workweekStart = Number.isInteger(wkRaw) && wkRaw >= 0 && wkRaw <= 6 ? wkRaw : DEFAULT_SCHEDULE_SETTINGS.workweekStart;
  return { timezone, workweekStart, scheduleName: normalizeScheduleName(row.schedule_name) };
}

/**
 * "Today" as YYYY-MM-DD in the given IANA timezone. Uses Intl (built-in, no dependency) — en-CA formats as
 * YYYY-MM-DD. Falls back to a UTC slice if the zone is somehow rejected (isValidTz guards the settings path,
 * so this is belt-and-braces). This is what a schedule "current/upcoming" filter should use — the server's
 * raw UTC date can be a day off near midnight for a non-UTC company.
 */
export function todayInTz(timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
