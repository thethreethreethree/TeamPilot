-- 0627 — when the night read each deal, and which smart trackers a call was not read for (2027-01-02; review round 80).
-- Re-runnable. Both columns are added nullable: rows written before 0627 keep null, read as before.
--
-- deal_warning_snapshots.read_at: the moment the nightly run read the deals a snapshot was judged from. The run reads the
-- deals, runs the agents, and only then writes the snapshots, so created_at is later than the read. An at-risk agent's
-- day claim made after the read means the snapshot missed a turn that already acted (the next check skips it); one made
-- before the read means the snapshot saw the deal recover, and a new turn acts (cross-exam round 80). null = unknown:
-- such a claim is treated as made after the read, the old behaviour.
--
-- smart_tracker_scans.unread_tracker_ids: on a failed read (ok = false), the smart trackers the call was not read for
-- when the rest were read (supervisor round 80: a later group failing, or trackers past the reads one scan may make).
-- null with ok = false = not read for any smart tracker, as before. Ids only, no customer words. At most 250: a scan
-- reads at most 10 live and 200 switched-off trackers.
alter table public.deal_warning_snapshots add column if not exists read_at timestamptz;
alter table public.smart_tracker_scans add column if not exists unread_tracker_ids uuid[]
  check (unread_tracker_ids is null or cardinality(unread_tracker_ids) <= 250);
