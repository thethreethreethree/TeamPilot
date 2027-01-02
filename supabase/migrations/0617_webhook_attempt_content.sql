-- 0617: what each webhook try carried, as a one-way fingerprint (cross-exam round 71).
--
-- A call's CRM delivery is assembled at send time (0330, 0611), so a retry can carry different content than the try
-- before it: the rep writes a follow-up, or the summary is rewritten, between the two. A CRM that de-duplicates on the
-- delivery id then drops the second one. The sender now keeps a sha-256 of the body it sent on each attempt; a retry
-- whose content changed is not sent under the old id but queued as a new delivery (send-cron).
--
-- A fingerprint, never the content: an erased call's words are not stored again here (CLAUDE.md §3.1.1).
-- Re-runnable: add column if not exists; the append-only rules on webhook_attempts are unchanged.

alter table public.webhook_attempts add column if not exists content_sha text
  check (content_sha is null or content_sha ~ '^[0-9a-f]{64}$');

comment on column public.webhook_attempts.content_sha is
  'sha-256 (hex) of the body sent on this try; null when nothing was sent. A retry whose content differs goes out as a new delivery.';
