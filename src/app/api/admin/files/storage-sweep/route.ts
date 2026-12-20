import { NextRequest, NextResponse } from "next/server";
import { getCurrentAuthContext } from "@/lib/supabase/auth-helpers";
import { rateLimit } from "@/lib/api/rateLimit";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteAssetBytes } from "@/lib/storage/assets";

/**
 * POST /api/admin/files/storage-sweep?days=90&confirm=true
 *
 * Audit 2026-06-26 finding C1: deprecated files keep their storage
 * bytes forever — `deleteAssetBytes` existed but was never called, so
 * soft-deleted files orphan their objects and storage grows unbounded.
 * This admin-only sweep reclaims bytes for files deprecated longer than
 * `days` ago.
 *
 * Per §3.1 (append-only): the files ROW is NEVER deleted — it is the
 * immutable record. Only the storage OBJECT (the freeable resource) is
 * purged. The row keeps storage_path for the chain; the bytes are gone.
 *
 * Per §2 (confirm hard-to-reverse actions): this is DRY-RUN by default.
 * Without ?confirm=true it only REPORTS what would be purged. The
 * operator must pass ?confirm=true to actually delete bytes. Idempotent:
 * re-running re-attempts deletes of already-purged objects, which
 * Supabase treats as a no-op.
 *
 * Retention default: 90 days. Operator overrides via ?days=N (min 7 —
 * a guard against accidentally purging recently-deleted files).
 *
 * Batches (review 2026-12-20): one call handles at most BATCH files, in id
 * order. When there are more, the answer carries `next` — call again with
 * ?after=<next> to reach them. Without the cursor every run re-read the same
 * first 1000 (purged rows still match) and the rest were never reached.
 */
const BATCH = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, {
    id: "admin-storage-sweep",
    windowMs: 60_000,
    max: 5,
  });
  if (limited) return limited;

  const auth = await getCurrentAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  if (!auth.isAdmin) {
    return NextResponse.json({ error: "Admin only." }, { status: 403 });
  }

  const daysRaw = Number(req.nextUrl.searchParams.get("days") ?? "90");
  const days = Number.isFinite(daysRaw) ? Math.max(7, Math.floor(daysRaw)) : 90;
  const confirm = req.nextUrl.searchParams.get("confirm") === "true";

  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const afterRaw = req.nextUrl.searchParams.get("after");
  if (afterRaw !== null && !UUID.test(afterRaw)) {
    return NextResponse.json({ error: "after must be a file id from a previous answer's next." }, { status: 400 });
  }

  // Scope to the admin's own company. Admin client (RLS bypass) is
  // safe here because we explicitly filter company_id = auth.companyId.
  const admin = createAdminClient();
  let query = admin
    .from("files")
    .select("id, storage_path, deprecated_at")
    .eq("company_id", auth.companyId)
    .not("deprecated_at", "is", null)
    .lt("deprecated_at", cutoff);
  if (afterRaw) query = query.gt("id", afterRaw);
  const { data: rows, error } = await query.order("id", { ascending: true }).limit(BATCH);
  if (error) {
    console.error("[admin/files/storage-sweep] query failed:", error);
    return NextResponse.json(
      { error: "Sweep query failed." },
      { status: 500 }
    );
  }

  const candidates = (rows ?? []) as Array<{
    id: string;
    storage_path: string;
    deprecated_at: string;
  }>;
  // A full batch may have more behind it: say where the next one starts.
  const next = candidates.length === BATCH ? candidates[candidates.length - 1]!.id : null;

  if (!confirm) {
    return NextResponse.json({
      dryRun: true,
      retentionDays: days,
      candidateCount: candidates.length,
      next,
      note: next
        ? "Dry run — no bytes deleted. This is one batch; call again with ?after=<next> for the rest, and ?confirm=true to purge."
        : "Dry run — no bytes deleted. Re-call with ?confirm=true to purge.",
      sample: candidates.slice(0, 20).map((c) => ({
        id: c.id,
        deprecatedAt: c.deprecated_at,
      })),
    });
  }

  let purged = 0;
  let failed = 0;
  for (const c of candidates) {
    const ok = await deleteAssetBytes(c.storage_path);
    if (ok) purged += 1;
    else failed += 1;
  }

  return NextResponse.json({
    dryRun: false,
    retentionDays: days,
    candidateCount: candidates.length,
    purged,
    failed,
    next,
    note: next
      ? "One batch purged; file rows preserved (append-only). Call again with ?confirm=true&after=<next> for the rest."
      : "Storage bytes purged; file rows preserved (append-only).",
  });
}
