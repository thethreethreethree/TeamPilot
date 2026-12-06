# BUILD - CI's migration audit passes again: shim matches production, replay guards on 11 migrations

### Migration audit\nread-path: supabase/migrations/*.sql -> scratch Postgres (fresh, then replay) -> RLS probes.\nwrite-path: none in production; the edited migrations are already applied there and are not re-run.
