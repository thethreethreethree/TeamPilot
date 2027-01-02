import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { buildCrmCall, CrmReadError } from "@/lib/coach/remote/crmExport";
import { createAdminClient } from "@/lib/supabase/admin";
import { constantTimeEqual } from "@/lib/api/constantTime";
import { OUTSIDE_READER } from "@/lib/api/publicApi";
import { isMissingColumnError } from "@/lib/coach/v5/migrationGuard";
import { CALL_CONTENT_EVENTS, endpointSecret, sendSigned, webhookBody, webhooksConfigured } from "@/lib/coach/remote/webhooks";

/**
 * GET /api/coach/remote/webhooks/send-cron — deliver due webhooks (RSS Phase 9, migration 0286; Gong F31.8).
 * Every 5 minutes (vercel.json). rss_webhook_due picks what to try: not yet delivered, under 6 attempts, past its
 * backoff (1, 2, 4, 8, 16 minutes), from the last 3 days, endpoint still on. Each try is a webhook_attempts row, and
 * is claimed first (0384 webhook_send_claims) so overlapping runs never send one attempt twice.
 * Fails LOUD (503) without CRON_SECRET or RSS_WEBHOOK_SIGNING_SECRET — an unsigned webhook is never sent.
 * A delivery about a call (its payload names a sessionId) is held back while that call has an active hide — the same
 * rule the public API applies (OUTSIDE_READER; outside review 2026-12-14). Checked at send time, so a hide made after
 * the webhook was queued still holds it. A held try is recorded as a failed attempt, so the delivery runs out its
 * attempts instead of blocking the queue; an unhide inside that window lets it go.
 */
export const maxDuration = 300;
const BATCH = 50;
// Recorded as the attempt of a call.brief_ready that a newer brief replaced (cross-exam round 68); shown in settings.
const SUPERSEDED = "Not sent, because a newer summary of this call goes in its own delivery";
// Recorded when a retry's content differs from what the try before it sent (cross-exam round 71): a CRM de-duplicates
// on the delivery id, so the changed call goes out under a new one.
const CHANGED = "Not sent, because the call changed after the earlier try; the update goes in its own delivery";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "CRON_SECRET not set — webhook sending disabled until configured." }, { status: 503 });
  if (!constantTimeEqual(req.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!webhooksConfigured()) {
    return NextResponse.json({ error: "RSS_WEBHOOK_SIGNING_SECRET not set — webhooks are queued but not sent." }, { status: 503 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("rss_webhook_due", { p_limit: BATCH });
  if (error) {
    console.error("[webhooks/send-cron] due query failed:", error.message);
    return NextResponse.json({ error: "Webhook queue unreadable." }, { status: 500 });
  }
  type Due = { delivery_id: number; company_id: string; endpoint_id: string; url: string; event: string; payload: unknown; created_at: string; attempts: number };
  const due = (data ?? []) as Due[];
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "https://elostate.com";
  let delivered = 0;
  let failed = 0;
  let skipped = 0;
  let claimErrors = 0;
  let held = 0;
  let recordErrors = 0;
  let superseded = 0;
  for (const d of due) {
    const sid = (d.payload as { sessionId?: unknown } | null)?.sessionId;
    if (typeof sid === "string") {
      const { data: hidden, error: hErr } = await admin.rpc("rss_call_hidden_for", { p_session: sid, viewer: OUTSIDE_READER });
      if (hErr) {
        // Unknown is not "not hidden": nothing is sent, and the run reports it (§1.5.3). Tried again next run.
        console.error(`[webhooks/send-cron] hide check failed delivery=${d.delivery_id}: ${hErr.message}`);
        claimErrors += 1;
        continue;
      }
      if (hidden === true) {
        const { error: hAErr } = await admin.from("webhook_attempts").insert({
          company_id: d.company_id, delivery_id: d.delivery_id, attempt_no: d.attempts + 1, ok: false, status: null,
          error: "Held back: this call is hidden, so nothing about it is sent.",
        });
        if (hAErr && hAErr.code !== "23505") console.error(`[webhooks/send-cron] held attempt not recorded delivery=${d.delivery_id}: ${hAErr.message}`);
        held += 1;
        continue;
      }
    }
    // The content is assembled before the claim, and its fingerprint is kept on the claim (cross-exam round 72): a try
    // sent but never recorded (the run stopped) still leaves what it sent on record, so the next try can't send changed
    // content under the same id. Reads only; a run that loses the claim sends nothing.
    let payload = d.payload;
    let readFailed: string | null = null;
    let contentSha: string | null = null;
    const pinned = d.event === "call.brief_ready" ? (d.payload as { transcriptVersion?: unknown } | null)?.transcriptVersion : undefined;
    const briefVersion: number | null = typeof pinned === "number" && typeof (d.payload as { sessionId?: unknown } | null)?.sessionId === "string" ? pinned : null;
    if (CALL_CONTENT_EVENTS.includes(d.event)) {
      const sid = (d.payload as { sessionId?: unknown } | null)?.sessionId;
      const extra = d.event === "call.brief_ready" ? { transcriptVersion: briefVersion } : {};
      try {
        const built =
          typeof sid === "string"
            ? await buildCrmCall(admin, d.company_id, sid, origin, d.event === "call.brief_ready" && briefVersion !== null ? { version: briefVersion } : undefined)
            : null;
        payload = built ? { ...built, ...extra } : { call: { id: sid ?? null }, missing: true, ...extra };
        contentSha = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
      } catch (e) {
        // A read failed: sending now would deliver a call with its summary or follow-up silently empty, and a CRM that
        // accepts it would close the delivery for good. Record a failed attempt without sending, so it retries.
        if (!(e instanceof CrmReadError)) throw e;
        console.error(`[webhooks/send-cron] payload not assembled delivery=${d.delivery_id}: ${e.message}`);
        readFailed = "Couldn't assemble the call; will retry.";
      }
    }
    // Claim this attempt before sending (0384): two overlapping runs both see it due, and only the claim's winner sends.
    const claim = { delivery_id: d.delivery_id, attempt_no: d.attempts + 1 };
    let { error: cErr } = await admin.from("webhook_send_claims").insert({ ...claim, company_id: d.company_id, ...(contentSha && !readFailed ? { content_sha: contentSha } : {}) });
    // Before 0618 is applied the claim has no fingerprint column: claimed without it (the attempt row still keeps one).
    if (cErr && isMissingColumnError(cErr, "content_sha")) ({ error: cErr } = await admin.from("webhook_send_claims").insert({ ...claim, company_id: d.company_id }));
    if (cErr) {
      if (cErr.code !== "23505") {
        // Not "another run has it": the claim itself can't be written, so nothing can be sent safely. Loud (§1.5.3).
        console.error(`[webhooks/send-cron] claim failed delivery=${d.delivery_id}: ${cErr.message}`);
        claimErrors += 1;
        continue;
      }
      // A claim with no attempt recorded after STALE_CLAIM_MS: the run that took it stopped before sending. Record that
      // attempt as failed, so the delivery moves on to its next attempt instead of being stuck behind the claim forever.
      else await closeStaleClaim(admin, d);
      skipped += 1; // another run has it
      continue;
    }
    // call.to_crm (0330) and call.brief_ready (0611): the queue holds only the call's id; the content is assembled now,
    // so it is current and an erased call sends only what is left. A call.brief_ready always carries the brief of its own
    // transcript version, so one delivery id never goes out with two different contents (a CRM de-duplicates on the id;
    // cross-exam round 70). An older version is not sent once a newer brief exists: a later delivery for this endpoint
    // carries it, queued here when the brief's own trigger queued none for it (the endpoint was paused then; round 69).
    const closeSuperseded = async (why: string = SUPERSEDED) => {
      const { error: sErr } = await admin.from("webhook_attempts").insert({
        company_id: d.company_id, delivery_id: d.delivery_id, attempt_no: d.attempts + 1, ok: true, status: null,
        error: why,
      });
      if (sErr && sErr.code !== "23505") {
        recordErrors += 1;
        console.error(`[webhooks/send-cron] superseded attempt not recorded delivery=${d.delivery_id}: ${sErr.message}`);
      }
      superseded += 1;
    };
    if (d.event === "call.brief_ready") {
      const v = briefVersion;
      const s = (d.payload as { sessionId?: unknown } | null)?.sessionId;
      if (typeof v === "number" && typeof s === "string") {
        const [{ data: later, error: lErr }, { data: newest, error: nErr }] = await Promise.all([
          admin
            .from("webhook_deliveries")
            .select("id")
            .eq("company_id", d.company_id)
            .eq("endpoint_id", d.endpoint_id)
            .eq("event", "call.brief_ready")
            .eq("payload->>sessionId", s)
            .gt("id", d.delivery_id)
            .limit(1),
          admin
            .from("remote_call_briefs")
            .select("transcript_version")
            .eq("company_id", d.company_id)
            .eq("session_id", s)
            .gt("transcript_version", v)
            .order("transcript_version", { ascending: false })
            .limit(1),
        ]);
        const newestVersion = (newest?.[0] as { transcript_version?: unknown } | undefined)?.transcript_version;
        if (lErr || nErr) {
          console.error(`[webhooks/send-cron] newer-brief check failed delivery=${d.delivery_id}: ${(lErr ?? nErr)?.message}`);
          readFailed = "Couldn't check for a newer summary of this call; will retry.";
        } else if ((later ?? []).length > 0) {
          await closeSuperseded();
          continue;
        } else if (typeof newestVersion === "number") {
          // A newer brief with no delivery for this endpoint: queue one for it here, for this endpoint alone.
          const { error: qErr } = await admin.from("webhook_deliveries").insert({
            company_id: d.company_id, endpoint_id: d.endpoint_id, event: "call.brief_ready",
            payload: { sessionId: s, transcriptVersion: newestVersion },
          });
          if (qErr) {
            console.error(`[webhooks/send-cron] newer summary not queued delivery=${d.delivery_id}: ${qErr.message}`);
            readFailed = "Couldn't queue the newer summary of this call; will retry.";
          } else {
            await closeSuperseded();
            continue;
          }
        }
      }
    }
    // One delivery id, one content (cross-exam round 71): the call is assembled at send time, so a retry can differ from
    // what the try before it sent (a follow-up written, the summary rewritten). A CRM that stored the first try and
    // de-duplicates on the id would drop the second, so a changed retry is queued as a new delivery instead.
    // The earlier tries' fingerprints are on their claims (taken before sending) and their attempt rows (after).
    if (!readFailed && contentSha && d.attempts > 0) {
      const earlier = (t: "webhook_attempts" | "webhook_send_claims") =>
        admin.from(t).select("attempt_no, content_sha").eq("company_id", d.company_id).eq("delivery_id", d.delivery_id).order("attempt_no", { ascending: false }).limit(12);
      const [{ data: prior, error: pErr }, { data: claimed, error: clErr }] = await Promise.all([earlier("webhook_attempts"), earlier("webhook_send_claims")]);
      const rErr = [pErr, clErr].find((e) => e && !isMissingColumnError(e, "content_sha"));
      if (rErr) {
        console.error(`[webhooks/send-cron] earlier try unreadable delivery=${d.delivery_id}: ${rErr.message}`);
        readFailed = "Couldn't check what the earlier try sent; will retry.";
      } else {
        const tries = ([...(prior ?? []), ...(claimed ?? [])] as Array<{ attempt_no?: unknown; content_sha?: unknown }>)
          .filter((x) => typeof x.content_sha === "string" && Number(x.attempt_no) < d.attempts + 1)
          .sort((a, b) => Number(b.attempt_no) - Number(a.attempt_no));
        const sentBefore = tries[0]?.content_sha;
        if (typeof sentBefore === "string" && sentBefore !== contentSha) {
          const { error: qErr } = await admin.from("webhook_deliveries").insert({
            company_id: d.company_id, endpoint_id: d.endpoint_id, event: d.event, payload: d.payload,
          });
          if (qErr) {
            console.error(`[webhooks/send-cron] changed call not queued delivery=${d.delivery_id}: ${qErr.message}`);
            readFailed = "Couldn't queue the changed call; will retry.";
          } else {
            await closeSuperseded(CHANGED);
            continue;
          }
        }
      }
    }
    const r = readFailed
      ? { ok: false, status: null, error: readFailed }
      : await sendSigned(d.url, endpointSecret(d.endpoint_id), webhookBody({ deliveryId: d.delivery_id, event: d.event, createdAt: d.created_at, payload }));
    const attempt = { company_id: d.company_id, delivery_id: d.delivery_id, attempt_no: d.attempts + 1, ok: r.ok, status: r.status, error: r.error };
    const sha = readFailed || !contentSha ? {} : { content_sha: contentSha };
    let { error: aErr } = await admin.from("webhook_attempts").insert({ ...attempt, company_id: d.company_id, ...sha });
    // Before 0617 is applied the fingerprint column is absent: record the attempt without it (never lose the attempt).
    if (aErr && isMissingColumnError(aErr, "content_sha")) ({ error: aErr } = await admin.from("webhook_attempts").insert({ ...attempt, company_id: d.company_id }));
    // 23505: an overlapping run already recorded this attempt number; its result stands.
    if (aErr && aErr.code !== "23505") {
      // Sent but not recorded: the claim goes stale and the delivery is tried again, so a received webhook can arrive
      // twice. Counted and fails the run (review 2026-12-14); receivers dedupe on the delivery id in the body.
      recordErrors += 1;
      console.error(`[webhooks/send-cron] attempt not recorded delivery=${d.delivery_id}: ${aErr.message}`);
    }
    if (r.ok) delivered += 1;
    else failed += 1;
  }
  if (claimErrors) return NextResponse.json({ error: "Some webhooks couldn't be checked or claimed, so they weren't sent.", tried: due.length, delivered, failed, skipped, held, superseded, claimErrors, recordErrors }, { status: 500 });
  if (recordErrors) return NextResponse.json({ error: "Some attempts were sent but not recorded; they may be sent again.", tried: due.length, delivered, failed, skipped, held, superseded, recordErrors }, { status: 500 });
  return NextResponse.json({ tried: due.length, delivered, failed, skipped, held, superseded, bounded: due.length >= BATCH });
}

/** Longer than a run's whole budget (maxDuration 300 s): a claim this old with no attempt belongs to a run that died. */
const STALE_CLAIM_MS = 10 * 60_000;

async function closeStaleClaim(admin: ReturnType<typeof createAdminClient>, d: { delivery_id: number; company_id: string; attempts: number }) {
  const { data: claim, error } = await admin.from("webhook_send_claims").select("created_at").eq("company_id", d.company_id).eq("delivery_id", d.delivery_id).eq("attempt_no", d.attempts + 1).maybeSingle();
  if (error || !claim || Date.now() - Date.parse(String(claim.created_at)) < STALE_CLAIM_MS) return;
  const { error: aErr } = await admin.from("webhook_attempts").insert({
    company_id: d.company_id, delivery_id: d.delivery_id, attempt_no: d.attempts + 1, ok: false, status: null,
    error: "Claimed by a run that stopped before recording this attempt (it may have been sent); retried as the next attempt.",
  });
  if (aErr && aErr.code !== "23505") console.error(`[webhooks/send-cron] stale claim not closed delivery=${d.delivery_id}: ${aErr.message}`);
}
