import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { constantTimeEqual } from "@/lib/api/constantTime";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * GET /api/care/rcd/retention-cron — RCD retention purge (Phase 3b; see docs/feature-specs/RCD-RAW-CONVERSATION-DATA.md).
 *
 * RCD stores CUSTOMER conversation content + media scraped from third-party channels — PII we chose to
 * hold (founder decision 2026-07-26). Holding PII without a retention path is the irresponsible half;
 * this is the responsible complement (§3.4). Deletes care_rcd_conversations older than the retention
 * window (cascade removes their messages + media ROWS), AND removes the media BYTES from the private
 * bucket first — so bytes are never orphaned (the recording-purge-cron discipline: never delete the
 * pointer before the object is gone).
 *
 * The ONLY delete path for RCD (the tables are content-immutable via triggers; app code never deletes).
 *
 * Window: RCD_RETENTION_DAYS (env), default 90. FOUNDER: set this to your actual retention policy for
 * customer PII, then schedule the cron. Auth: CRON_SECRET Bearer (constantTimeEqual), 503 if unset.
 * DORMANT until: 0194 applied + CRON_SECRET set + a vercel.json entry added — nothing purges until then.
 * Bounded batch with an honest `bounded` flag (§3.4) — never a silent "all done".
 */

export const runtime = "nodejs";
export const maxDuration = 60;

const BUCKET = "care-rcd-media";
const BATCH = 200;
// Batches a run may read (sweep 2026-12-25): one batch a day pinned the oldest 200, so 200 captures that cannot be
// removed blocked every newer one for good, and more than 200 expiring a day grew a backlog the daily run never caught
// up with. A run now reads on past the ones it could not remove, up to this many batches or the time budget.
const MAX_BATCHES = 10;
const TIME_BUDGET_MS = 40_000;

function retentionDays(): number {
  const parsed = parseInt(process.env.RCD_RETENTION_DAYS ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 90;
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET not set — RCD retention purge disabled until configured." },
      { status: 503 }
    );
  }
  const header = req.headers.get("authorization") ?? "";
  if (!constantTimeEqual(header, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const days = retentionDays();
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const began = Date.now();
  let purged = 0;
  let storageErrors = 0;
  let scanned = 0;
  let lastFull = false;
  // Where the next batch starts: just past the last capture this run read (removed or not), oldest first.
  let after: { at: string; id: string } | null = null;
  for (let batch = 0; batch < MAX_BATCHES && Date.now() - began < TIME_BUDGET_MS; batch++) {
    // Oldest-first so a backlog can't starve the oldest expired captures.
    let q = admin.from("care_rcd_conversations").select("id, captured_at").lt("captured_at", cutoff);
    if (after) q = q.or(`captured_at.gt."${after.at}",and(captured_at.eq."${after.at}",id.gt.${after.id})`);
    const { data: expired, error } = await q
      .order("captured_at", { ascending: true })
      .order("id", { ascending: true }) // ties broken the same way every run
      .limit(BATCH);
    if (error) {
      // Missing table (0194 unapplied): nothing to purge. Any other read error is a failure the scheduler must see
      // (review 2026-12-14): a 200 with purged 0 read as "nothing expired" while expired captures stayed.
      if (["PGRST205", "42P01"].includes(String(error.code))) return NextResponse.json({ purged: 0, scanned: 0, note: "no rcd table", retentionDays: days });
      console.error(`[rcd/retention-cron] expired read failed: ${error.message}`);
      return NextResponse.json({ error: "Couldn't read the expired captures.", purged, storageErrors, scanned }, { status: 500 });
    }
    const rows = (expired ?? []) as Array<{ id: string; captured_at: string }>;
    scanned += rows.length;
    lastFull = rows.length >= BATCH;
    const expiredIds = rows.map((r) => r.id);
    const last = rows[rows.length - 1];
    after = last && typeof last.captured_at === "string" ? { at: last.captured_at, id: last.id } : null;

    // Collect ALL media byte-paths for the batch in ONE query (not N+1), grouped by conversation, BEFORE
    // any delete (else the cascade wipes the pointers and the objects orphan).
    const pathsByConv = new Map<string, string[]>();
    if (expiredIds.length > 0) {
      // Every path, paged (review 2026-12-14): one read stopped at 1000 rows (a conversation can hold far more media) and
      // ignored its error, and the conversations were then deleted anyway — the cascade removed the pointers and the
      // files stayed in the bucket for good. A failed read now deletes nothing more.
      let media: Array<{ conversation_id: string; storage_path: string }>;
      try {
        media = await fetchAllPagedIn<{ conversation_id: string; storage_path: string }>(
          expiredIds,
          (chunk, from, to) => admin.from("care_rcd_media").select("conversation_id, storage_path, id").in("conversation_id", chunk).order("id").range(from, to),
          { label: "rcd media paths", maxRows: 500_000 },
        );
      } catch (e) {
        console.error(`[rcd/retention-cron] media read failed: ${e instanceof Error ? e.message : String(e)}`);
        return NextResponse.json({ error: "Couldn't read the expired captures' files, so nothing more was deleted.", purged, storageErrors, scanned }, { status: 500 });
      }
      for (const m of media) {
        const cid = m.conversation_id as string;
        const p = m.storage_path as string;
        if (typeof p !== "string" || !p) continue;
        const list = pathsByConv.get(cid) ?? [];
        list.push(p);
        pathsByConv.set(cid, list);
      }
    }

    for (const convId of expiredIds) {
      // Remove this conversation's bytes, THEN delete the row — per-conversation so a storage failure
      // leaves that one row for the next run rather than orphaning its bytes. "Already gone" converges.
      const paths = pathsByConv.get(convId) ?? [];
      let removeFailed = false;
      // In slices: one remove call per conversation could carry thousands of paths.
      for (let i = 0; i < paths.length && !removeFailed; i += 500) {
        const { error: rmErr } = await admin.storage.from(BUCKET).remove(paths.slice(i, i + 500));
        if (rmErr && !/not found|does not exist/i.test(rmErr.message)) removeFailed = true;
      }
      if (removeFailed) {
        storageErrors += 1;
        continue;
      }
      const { error: delErr } = await admin.from("care_rcd_conversations").delete().eq("id", convId);
      if (!delErr) purged += 1;
      else storageErrors += 1;
    }
    if (!lastFull || !after) break;
  }

  return NextResponse.json({
    purged,
    storageErrors,
    scanned,
    bounded: lastFull, // true = more may remain; not a silent "all clear"
    retentionDays: days,
    // A capture that cannot be removed is passed over for the rest of the run, so it no longer holds back newer ones;
    // the run still fails when any removal failed, so the scheduler log shows it (review 2026-12-14).
  }, { status: storageErrors > 0 ? 500 : 200 });
}
