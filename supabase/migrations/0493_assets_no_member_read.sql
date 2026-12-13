-- 0493 — a signed-in member can no longer read files in the shared assets bucket directly (review 2026-12-13).
-- Re-runnable.
--
-- 0062 let any authenticated user SELECT every object under their company's folder in 'assets-v1'. Call recordings
-- live there ({company}/{session}/recording.webm, stitchSessionAudio.ts), so any member could download — or sign a
-- link to — any call of their company straight from storage: past the reporting tree, hidden and private calls, and
-- trims (a trimmed section is a privacy promise, 0284). [OBSERVED 2026-12-13] the policy was live in production.
--
-- Nothing in the app reads this bucket as the user: every server read and signed link goes through the service role
-- after the route's own checks (storage/assets.ts signAssetUrl/downloadAssetBytes), and every browser or phone upload
-- uses a signed upload URL, which needs no policy. The INSERT policy is left as it is (writing, not reading).

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "assets-v1: authenticated SELECT in own company path" on storage.objects';
  end if;
end $$;
