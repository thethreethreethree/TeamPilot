-- 0569 — one file record per stored object (2026-12-21; C.A.R.E review). Re-runnable.
--
-- The confirm step of a signed upload checks that no record already holds the path (src/lib/storage/confirmPath.ts),
-- then inserts one. Two confirms of the same path at once both passed the check and made two records for one object:
-- two attachment messages, and deleting either record later removed the bytes under the other. Only createFileRecord
-- inserts into files, always with a freshly minted path, so nothing legitimate shares one. A probe on 2026-12-21 found
-- no duplicate paths (0 of 55 rows), so the index builds on the live table as it is.
--
-- The losing confirm now fails on 23505; its cleanup (deleteUnclaimedUpload) re-checks, finds the winner's record and
-- leaves the bytes alone.

create unique index if not exists files_storage_path_unique
  on public.files (storage_path)
  where storage_path is not null;
