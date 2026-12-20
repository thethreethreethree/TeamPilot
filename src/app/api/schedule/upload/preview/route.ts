import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { readBody } from "@/lib/api/validate";
import { parseCsvToGrid } from "@/lib/schedule/csvGrid";
import { parseScheduleGrid, MAX_GRID_ROWS } from "@/lib/schedule/gridParser";
import { dateSpan, type ImportConflict } from "@/lib/schedule/importPlanner";
import { readImportChecks } from "@/lib/schedule/commitImport";
import { IsoDaySchema } from "@/lib/datetime/isoDay";

/**
 * Schedule Management System — Phase 5 file-upload PREVIEW (S3, parse-then-confirm).
 *
 * POST a CSV plus the resolved header dates + a shift-code map (both proposed by the LLM and CONFIRMED by
 * the manager, per the founder's parse-then-confirm pick), and get back the structured preview of what an
 * import WOULD create — staff, per-day entries, and any UNKNOWN codes that still need mapping. NOTHING is
 * persisted here; the manager reviews this preview, then a separate commit step writes the roster + events.
 *
 * Manager-only (a roster import is a manager action). CSV is text-capped (a cheap DoS guard); the parse is
 * the deterministic core (csvGrid + gridParser), so this route is pure plumbing over tested logic.
 */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Body = z.object({
  csv: z.string().min(1).max(1_000_000), // ~1MB text cap
  headerDates: z.array(IsoDaySchema).min(1).max(400),
  codeMap: z.record(z.string().min(1).max(40), z.union([z.object({ start: hhmm, end: hhmm }), z.literal("off")])).default({}),
  headerRowIndex: z.number().int().nonnegative().max(50).optional(),
});

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "schedule-upload-preview", windowMs: 60_000, max: 30 });
  if (limited) return limited;

  const body = await readBody(req, Body);
  if (body instanceof NextResponse) return body;

  const ctx = await getCurrentAuthContext();
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if (!ctx.isAdmin) return NextResponse.json({ error: "Only a manager can import a schedule." }, { status: 403 });

  const grid = parseCsvToGrid(body.csv, { headerRowIndex: body.headerRowIndex });
  // Bound rows BEFORE the rows × headerDates expansion (a large paste would otherwise OOM the function). Graceful
  // 413 with the real count, never a silent truncation or an opaque crash (§3.4).
  if (grid.rows.length > MAX_GRID_ROWS) {
    return NextResponse.json(
      { error: `That schedule has ${grid.rows.length} staff rows — the import limit is ${MAX_GRID_ROWS}. Split it into smaller files.` },
      { status: 413 },
    );
  }
  const parsed = parseScheduleGrid({ headerDates: body.headerDates, rows: grid.rows, codeMap: body.codeMap });

  // Replace-the-week honesty (§3.4): how many EXISTING shifts a commit would supersede, so the manager sees
  // that a re-import replaces (not silently deletes) before confirming. Same supersededShiftIds the commit
  // uses → the warned count matches what actually happens. A read failure here must not block the preview.
  const shiftEntries = parsed.entries.filter((e) => e.kind === "shift");
  const span = dateSpan(shiftEntries); // the date range a re-import would replace — shown so a typo'd date is obvious
  // null = the count could not be read: the page says so instead of implying nothing is replaced.
  let willReplace: number | null = null;
  // Shifts a manual assign would object to (a departed colleague, approved time off); null = couldn't check.
  let conflicts: ImportConflict[] | null = null;
  try {
    const sb = await createClient();
    ({ willReplace, conflicts } = await readImportChecks(sb, ctx.companyId, shiftEntries));
  } catch (e) {
    console.error("[schedule/upload/preview] supersede count failed (non-blocking):", e instanceof Error ? e.message : e);
  }

  // The preview: exactly what a commit would create, plus the codes still needing a mapping (so the manager
  // fixes the map before committing — never a silent drop or a guessed shift).
  return NextResponse.json({
    staff: parsed.staff,
    entryCount: parsed.entries.length,
    shifts: shiftEntries.length,
    off: parsed.entries.filter((e) => e.kind === "off").length,
    unknownCodes: parsed.unknownCodes,
    entries: parsed.entries,
    willReplace,
    conflicts,
    replaceFrom: span?.from ?? null,
    replaceTo: span?.to ?? null,
    readyToCommit: parsed.unknownCodes.length === 0,
  });
}
