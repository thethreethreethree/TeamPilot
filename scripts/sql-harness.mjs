#!/usr/bin/env node
// scripts/sql-harness.mjs — the claims that only executed SQL can check.
//
// WHY THIS EXISTS. Three builds on 2026-09-22 each closed with the same residual, in their own
// words:
//
//   · 0264's view `unreviewed_violation_flags` — "the TypeScript tests exercise a double of it,
//     not the view. A change to the view's WHERE clause would not fail a single unit test."
//   · `listFiles`' `!inner` embed — "asserted against a mock of the query builder, not against
//     PostgREST. A malformed embed string would fail at runtime with the suite green."
//   · `POST /api/team/departments` — "the authority check lives in RLS, deliberately. No test runs
//     as a non-admin and watches the write fail."
//
// Three builds naming the same missing capability is the class surfacing (A26). This is its home.
//
// ─── WHAT IT DELIBERATELY IS NOT ─────────────────────────────────────────────────────────────
//
// Not a database-testing framework. It has THREE named subjects, and the reason is A30: a gate
// must be precise or not exist. A general facility for "testing against Postgres" is a week of
// work whose first real use would still be these three.
//
// ─── THE DATABASE, AND WHY NOT THE OTHER ONE ─────────────────────────────────────────────────
//
// Its own, `sql_harness_scratch` — NOT `migration_audit_scratch`.
//
// That one is dropped and recreated by the migration audit on every run. Reading a database while
// another process rebuilds it produced a wrong policy count on 2026-09-22 that was reported to the
// founder as fact and had to be corrected: a partial answer to a counting query looks exactly like
// a complete one. A harness that races its own toolchain answers differently depending on what
// else is running, which is the opposite of what it is for.
//
// ─── THE COST, AND THE STALENESS KEY ─────────────────────────────────────────────────────────
//
// Replaying 264 migrations takes ~2 minutes, which is not affordable on every `npm run check`. So
// the database is built ONCE and kept, with a hash of the migration set stored inside it. A run
// rebuilds only when that hash has moved.
//
// The key is the harness's own version of the bug it exists to catch — compute it wrong and it
// tests yesterday's schema, confidently. So it hashes the NAMES AND CONTENTS of every migration
// file, not a count and not an mtime: a count misses an edit, and an mtime moves when nothing did.
//
// ─── SKIPPING ────────────────────────────────────────────────────────────────────────────────
//
// A skip that reads as a pass is the single most likely way this file causes harm — it would turn
// three honest residuals into three false assurances. So it says WHY, and it says it is not a
// pass, following `migration-apply-audit.mjs`, whose own comment records learning this:
//
//     "SKIPPED — no reachable Postgres" is true of a machine with no Postgres and equally true of
//     a running server whose role is named something else, and those two need completely
//     different actions from the reader.

import pg from "pg";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const MIG_DIR = "supabase/migrations";
const SHIM = "scripts/sql/supabase-shim.sql";
const DB = process.env.SQL_HARNESS_DB ?? "sql_harness_scratch";
// The same env vars the migration audit uses, deliberately — one source for how this repository
// reaches Postgres, rather than a parallel convention that drifts from it (§2.2).
const MAINT_DB = process.env.MIGRATION_AUDIT_MAINT_DB ?? process.env.PGDATABASE ?? "postgres";

/**
 * A connection string for `pg`, from the same environment the rest of the repo uses.
 *
 * `MIGRATION_AUDIT_PSQL` is a COMMAND ("docker exec -i ics-postgres psql -U ics"), not a URL, so
 * it is parsed for what `pg` needs: the -U role and, when the command runs through docker, the
 * container's mapped port on localhost. Anything it cannot infer falls back to libpq's own
 * defaults via PGHOST/PGUSER/PGPASSWORD, which is what CI sets.
 */
function connection(database) {
  const cmd = process.env.MIGRATION_AUDIT_PSQL ?? "";
  const user = /-U\s+(\S+)/.exec(cmd)?.[1] ?? process.env.PGUSER ?? "postgres";
  return {
    host: process.env.PGHOST ?? "localhost",
    port: Number(process.env.PGPORT ?? 5432),
    user,
    password: process.env.PGPASSWORD ?? undefined,
    database,
    // Production sessions run in UTC (Supabase). Pin it so current_date here is the same day production sees,
    // whatever zone the machine running the harness is in (0583's company-day claims depend on it).
    options: "-c TimeZone=UTC",
  };
}

async function connect(database) {
  const c = new pg.Client(connection(database));
  await c.connect();
  return c;
}

/** Null when reachable, otherwise WHY — see the header. */
async function unreachableReason() {
  try {
    const c = await connect(MAINT_DB);
    await c.end();
    return null;
  } catch (e) {
    // Never an empty reason: an empty string is falsy and reads as REACHABLE. On macOS `localhost` is ::1 AND
    // 127.0.0.1, so a refused connection is an AggregateError whose own .message is "" (2026-11-21: the harness
    // then built the database against nothing and crashed with "sql-harness: " instead of skipping honestly).
    const inner = Array.isArray(e?.errors) ? e.errors.map((x) => x?.message || x?.code).filter(Boolean).join("; ") : "";
    return String(e?.message || inner || e?.code || "connection failed with no message").split("\n")[0];
  }
}

/** Names AND contents of every migration. A count misses an edit; an mtime moves when nothing did. */
function migrationKey() {
  const h = createHash("sha256");
  for (const f of readdirSync(MIG_DIR).filter((n) => n.endsWith(".sql")).sort()) {
    h.update(f);
    h.update(readFileSync(join(MIG_DIR, f)));
  }
  return h.digest("hex").slice(0, 32);
}

async function buildDatabase(key) {
  const maint = await connect(MAINT_DB);
  await maint.query(`drop database if exists ${DB}`);
  await maint.query(`create database ${DB}`);
  await maint.end();

  const c = await connect(DB);
  await c.query(readFileSync(SHIM, "utf8"));
  for (const f of readdirSync(MIG_DIR).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await c.query(readFileSync(join(MIG_DIR, f), "utf8"));
    } catch (e) {
      await c.end();
      throw new Error(`migration ${f} failed while building the harness database: ${e.message}`);
    }
  }
  await c.query(`create table if not exists _harness_meta (key text primary key, built_at timestamptz not null default now())`);
  await c.query(`delete from _harness_meta`);
  await c.query(`insert into _harness_meta (key) values ($1)`, [key]);
  await c.end();
}

/** The database, built if absent and rebuilt if the migration set moved. */
async function ensureDatabase() {
  const key = migrationKey();
  let c = null;
  try {
    c = await connect(DB);
    const { rows } = await c.query(`select key from _harness_meta limit 1`);
    if (rows[0]?.key === key) return { built: false, key };
  } catch {
    /* absent or unreadable — rebuild below */
  } finally {
    // Closed on every path (2026-12-12): a half-built database (no _harness_meta) used to leave this connection open,
    // and the rebuild's DROP then failed "being accessed by other users", hiding the migration error that caused it.
    await c?.end().catch(() => {});
  }
  await buildDatabase(key);
  return { built: true, key };
}

/* ─── The claims ──────────────────────────────────────────────────────────────────────────── */

/**
 * Each claim gets a transaction of its own and is ROLLED BACK, including on failure. A claim that
 * leaked would make the next one depend on the order they happen to run in.
 */
async function claim(c, name, fn) {
  await c.query("begin");
  try {
    await fn();
    return { name, ok: true };
  } catch (e) {
    return { name, ok: false, why: String(e?.message ?? e).split("\n")[0] };
  } finally {
    await c.query("rollback");
  }
}

const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

/** A company + a rep + one scored pitch, seeded inside the caller's transaction. */
async function seedPitch(c, { violation = true } = {}) {
  await c.query(`set local session_replication_role = replica`);
  await c.query(`insert into companies (id, name) values ('a0000000-0000-4000-8000-000000000001','Harness Co')`);
  await c.query(
    `insert into pitch_scores (id, company_id, rep_id, recorded_at, rubric_version, qualifying, not_qualifying_reason)
     values ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001', now(), 'v1', true, null)`
  );
  if (violation) {
    await c.query(
      `insert into pitch_score_events (company_id, pitch_id, type, item_id, points, evidence)
       values ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','violation','viol.rude',10,'harness')`
    );
  }
  await c.query(`set local session_replication_role = origin`);
}

async function run() {
  console.log("═══ SQL harness — the claims only executed SQL can check ═══");

  const unreachable = await unreachableReason();
  if (unreachable) {
    console.log(`  SKIPPED — no reachable Postgres (tried maintenance db "${MAINT_DB}").`);
    console.log(`  pg said: ${unreachable}`);
    console.log("  Set PGHOST / PGPORT / PGUSER / PGPASSWORD to reach one.");
    // NAMED BY THEIR DATABASE OBJECTS, not described. A reader who sees this skip needs to know
    // exactly what they are not being told, in terms they can go and check by hand.
    console.log("  THIS IS NOT A PASS. These claims went UNCHECKED:");
    console.log("    · unreviewed_violation_flags — an overridden flag must leave the view (0264)");
    console.log("    · unreviewed_violation_flags — security_invoker must still be set on it");
    console.log("    · profile_departments — the RLS policy must admit an admin and refuse a member");
    console.log("    · RSS read rules (0282/0284/0286) — audit log, erasure, webhooks, retention, trims, training, trimmed transcript");
    console.log("    · manager_id not self-settable (0272); invitations accepted only via accept_invitation (0297); anon reads 0, no error (0298)");
    process.exit(0);
  }

  const { built, key } = await ensureDatabase();
  console.log(`  Database:  ${DB} (${built ? "rebuilt — the migration set moved" : "reused"}, key ${key.slice(0, 8)})`);

  const c = await connect(DB);
  const results = [];

  // ── CLAIM 1 — 0264's view is an anti-join, not a list of every violation ──────────────────
  results.push(
    await claim(c, "unreviewed_violation_flags excludes a flag that has an override", async () => {
      await seedPitch(c);
      const before = await c.query(`select count(*)::int as n from unreviewed_violation_flags`);
      must(before.rows[0].n === 1, `expected the unreviewed flag to be listed, saw ${before.rows[0].n}`);

      await c.query(`set local session_replication_role = replica`);
      await c.query(
        `insert into pitch_score_overrides (company_id, pitch_id, item_type, item_id, new_value, reason, actor_id)
         values ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','violation','viol.rude','removed','harness','c0000000-0000-4000-8000-000000000001')`
      );
      const after = await c.query(`select count(*)::int as n from unreviewed_violation_flags`);
      must(after.rows[0].n === 0, `an overridden flag must leave the view, saw ${after.rows[0].n}`);
    })
  );

  // ── CLAIM 2 — the view runs as the invoker, so RLS applies ────────────────────────────────
  //
  // A30's own incident is 19 views that read across the tenant boundary because this was missing.
  // `rls:audit` checks the migration TEXT; this checks the database.
  results.push(
    await claim(c, "the view is security_invoker in the database, not just in the migration", async () => {
      const { rows } = await c.query(
        `select reloptions from pg_class where relname = 'unreviewed_violation_flags'`
      );
      must(rows.length === 1, "the view does not exist");
      must(
        (rows[0].reloptions ?? []).includes("security_invoker=true"),
        `expected security_invoker=true, saw ${JSON.stringify(rows[0].reloptions)}`
      );
    })
  );

  // ── CLAIM 3 — profile_departments admits an admin and refuses everyone else ───────────────
  //
  // The department-assign route uses the caller-scoped client so this policy IS the authority
  // (§2.2). Nothing in that build's tests runs as a non-admin.
  results.push(
    await claim(c, "profile_departments admits an admin and refuses a member", async () => {
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into auth.users (id) values ('d0000000-0000-4000-8000-000000000001'),('d0000000-0000-4000-8000-000000000002')`);
      await c.query(`insert into companies (id, name) values ('a0000000-0000-4000-8000-000000000002','Harness Co 2')`);
      await c.query(
        `insert into profiles (id, company_id, role) values
         ('d0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','admin'),
         ('d0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002','Member')`
      );
      await c.query(`insert into departments (id, company_id, name) values ('e0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002','Harness Dept')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);

      // As the ADMIN — must be allowed.
      await c.query(`set local role authenticated`);
      await c.query(`set local "request.jwt.claim.sub" = 'd0000000-0000-4000-8000-000000000001'`);
      await c.query(
        `insert into profile_departments (profile_id, department_id, assigned_by)
         values ('d0000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000001')`
      );

      // As the MEMBER — must be refused.
      await c.query(`set local "request.jwt.claim.sub" = 'd0000000-0000-4000-8000-000000000002'`);
      await c.query("savepoint s");
      let refused = false;
      try {
        await c.query(
          `insert into profile_departments (profile_id, department_id, assigned_by)
           values ('d0000000-0000-4000-8000-000000000001','e0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000002')`
        );
      } catch {
        refused = true;
      }
      await c.query("rollback to savepoint s");
      must(refused, "a Member was allowed to assign a department — the RLS policy is not holding");
    })
  );

  // ── CLAIM 4 — the RSS read rules hold for real signed-in users (0282, 0284, 0286) ──────────
  //
  // Each RSS table's select policy, executed as five people: a CEO (company admin), a sales manager with one report, that
  // report, a rep outside the manager's tree, and another company's admin. Also: a trimmed line is gone from
  // coaching_transcript_segments_current for every reader (rss_line_trimmed, 0284). Recorded first in
  // docs/tbc/2026-11-20-rss-p9 (PGlite 16.4, all passing); this keeps it as a gate on real Postgres.
  results.push(
    await claim(c, "RSS read rules: who sees audit, erasure, webhooks, retention, trims, training, trimmed lines", async () => {
      const id = (n) => `f1000000-0000-4000-8000-0000000000${n}`;
      const [C, C2, CEO, MGR, REP, REP2, X, S1] = ["c1", "c2", "a1", "a2", "a3", "a4", "a5", "b1"].map(id);
      // The CEO is not a Sales Coach rep (sales_coach_role null): rss_tree_active (0273) switches the tree on only when
      // EVERY 'staff' profile has a manager, and an unmanaged 'staff' CEO would keep managers on company-wide view.
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','RSS Co'),('${C2}','RSS Other')`);
      await c.query(`insert into auth.users (id) values ('${CEO}'),('${MGR}'),('${REP}'),('${REP2}'),('${X}')`);
      await c.query(
        `insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
         ('${CEO}','${C}','CEO',null,'active',null), ('${MGR}','${C}','Member','admin','active','${CEO}'),
         ('${REP}','${C}','Member','staff','active','${MGR}'), ('${REP2}','${C}','Member','staff','active','${CEO}'),
         ('${X}','${C2}','CEO',null,'active',null)`
      );
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${REP}','phone','2026-11-20T10:00:00Z')`);
      await c.query(
        `insert into coaching_transcript_segments (session_id, speaker, text, seq, spoken_at, version) values
         ('${S1}','customer','visible',1,'2026-11-20T10:00:05Z',1), ('${S1}','customer','cut me',2,'2026-11-20T10:01:00Z',1)`
      );
      await c.query(`insert into recording_trims (company_id, session_id, start_ms, end_ms, trimmed_by) values ('${C}','${S1}',55000,70000,'${MGR}')`);
      await c.query(`insert into audit_log (company_id, actor_id, action, object_type, object_id) values ('${C}','${MGR}','recording.trim','coaching_session','${S1}')`);
      await c.query(`insert into company_recording_settings (company_id, keep_last_per_rep, set_by) values ('${C}',30,'${CEO}')`);
      await c.query(`insert into erasure_requests (company_id, requested_by, match_kind, match_hash, match_hint) values ('${C}','${CEO}','phone','${"b".repeat(64)}','phone x0123')`);
      await c.query(`insert into webhook_endpoints (company_id, url, events, created_by) values ('${C}','https://h.example.com',array['session.scored'],'${CEO}')`);
      await c.query(`insert into training_scenarios (id, company_id, title, persona, situation, focus, channel, difficulty, length_min, created_by) values ('${id("d1")}','${C}','T','P','S','F','phone','easy',5,'${MGR}')`);
      await c.query(`insert into training_assignments (company_id, scenario_id, rep_id, assigned_by, due_at) values ('${C}','${id("d1")}','${REP}','${MGR}', now()), ('${C}','${id("d1")}','${REP2}','${CEO}', now())`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);

      const people = { CEO, MGR, REP, REP2, X };
      const expect = [
        ["audit_log", `select 1 from audit_log where company_id in ('${C}','${C2}')`, { CEO: 1, MGR: 0, REP: 0, REP2: 0, X: 0 }],
        ["erasure_requests", `select 1 from erasure_requests where company_id in ('${C}','${C2}')`, { CEO: 1, MGR: 0, REP: 0, REP2: 0, X: 0 }],
        ["webhook_endpoints", `select 1 from webhook_endpoints where company_id in ('${C}','${C2}')`, { CEO: 1, MGR: 0, REP: 0, REP2: 0, X: 0 }],
        ["company_recording_settings", `select 1 from company_recording_settings where company_id in ('${C}','${C2}')`, { CEO: 1, MGR: 1, REP: 1, REP2: 1, X: 0 }],
        ["recording_trims", `select 1 from recording_trims where session_id = '${S1}'`, { CEO: 1, MGR: 1, REP: 1, REP2: 0, X: 0 }],
        ["training_assignments", `select 1 from training_assignments where company_id = '${C}'`, { CEO: 2, MGR: 1, REP: 1, REP2: 1, X: 0 }],
        ["trimmed transcript", `select 1 from coaching_transcript_segments_current where session_id = '${S1}'`, { CEO: 1, MGR: 1, REP: 1, REP2: 0, X: 0 }],
      ];
      await c.query(`set local role authenticated`);
      const wrong = [];
      for (const [table, sql, want] of expect) {
        for (const [who, uid] of Object.entries(people)) {
          await c.query(`set local "request.jwt.claim.sub" = '${uid}'`);
          const n = (await c.query(sql)).rowCount;
          if (n !== want[who]) wrong.push(`${table} as ${who}: saw ${n}, expected ${want[who]}`);
        }
      }
      await c.query(`reset role`);
      must(wrong.length === 0, wrong.join("; "));
    })
  );

  // ── CLAIM 5 — access-bearing writes and anonymous reads (0272, 0297, 0298) ────────────────────
  //
  // manager_id decides who sees a rep's calls, so a rep must not be able to set their own (0272 guard; OPEN.md
  // rss-p0 "an executed SQL test shows…"). An invitation is accepted only through accept_invitation (0297): a member
  // writing accepted_* directly is refused, revoking still works. An anonymous read of an RSS-policy table returns
  // zero rows, never a permission error (0298 — found by verify:live on the production apply). Recorded first on
  // PGlite 16.4 in docs/tbc/2026-11-20-rss-p9; this keeps it as a gate on real Postgres.
  results.push(
    await claim(c, "manager_id is not self-settable; invitations accept only via accept_invitation; anon reads 0, no error", async () => {
      const id = (n) => `f2000000-0000-4000-8000-0000000000${n}`;
      const [C, CEO, MGR, REP, PAL, S1, INV] = ["c1", "a1", "a2", "a3", "a4", "b1", "d1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim5 Co')`);
      await c.query(`insert into auth.users (id, email) values ('${CEO}','ceo@c5.test'),('${MGR}','m@c5.test'),('${REP}','r@c5.test'),('${PAL}','p@c5.test')`);
      await c.query(
        `insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
         ('${CEO}','${C}','CEO',null,'active',null), ('${MGR}','${C}','Member','admin','active','${CEO}'),
         ('${REP}','${C}','Member','staff','active','${MGR}'), ('${PAL}','${C}','Member','admin','active','${CEO}')`
      );
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context) values ('${S1}','${C}','${REP}','phone')`);
      await c.query(`insert into team_invitations (id, company_id, email, role, code, invited_by) values ('${INV}','${C}','new@c5.test','Member','c5code','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to anon, authenticated`);
      await c.query(`grant select, update on all tables in schema public to authenticated`);
      await c.query(`grant select on all tables in schema public to anon`);

      const refusedAs = async (uid, sql) => {
        await c.query("savepoint w");
        await c.query(`set local role authenticated`);
        await c.query(`set local "request.jwt.claim.sub" = '${uid}'`);
        let refused = false;
        try {
          await c.query(sql);
        } catch {
          refused = true;
        }
        await c.query("rollback to savepoint w");
        await c.query(`reset role`);
        return refused;
      };
      must(await refusedAs(REP, `update profiles set manager_id = '${PAL}' where id = '${REP}'`), "a rep moved themselves under another manager (manager_id not guarded)");
      must(await refusedAs(REP, `update team_invitations set accepted_by = '${REP}', accepted_at = now() where id = '${INV}'`), "a member marked an invitation accepted directly (0297)");
      must(!(await refusedAs(REP, `update team_invitations set revoked_at = now(), revoked_by = '${REP}', revoke_reason = 'r' where id = '${INV}'`)), "revoking an invitation was refused (0297 must leave revocation alone)");

      // The privileged writer (service role / owner, as /api/team/set-manager) can.
      await c.query(`update profiles set manager_id = '${PAL}' where id = '${REP}'`);
      const now = (await c.query(`select manager_id from profiles where id = '${REP}'`)).rows[0].manager_id;
      must(now === PAL, `the privileged writer could not set manager_id (got ${now})`);

      // Anonymous reads: zero rows, never an error (0298).
      const anonErrors = [];
      for (const t of ["coaching_sessions", "pitch_scores", "recording_comments", "coaching_transcript_segments"]) {
        await c.query("savepoint a");
        await c.query(`set local role anon`);
        try {
          const n = (await c.query(`select count(*)::int n from ${t}`)).rows[0].n;
          if (n !== 0) anonErrors.push(`${t}: anon saw ${n}`);
        } catch (e) {
          anonErrors.push(`${t}: ${String(e?.message ?? e).split("\n")[0]}`);
        }
        await c.query("rollback to savepoint a");
        await c.query(`reset role`);
      }
      must(anonErrors.length === 0, anonErrors.join("; "));
    })
  );

  // ── CLAIM 6 — Remote Sales Macro Mode's pipeline and day plan (0303) ─────────────────────────────
  //
  // The pipeline is append-only (§3.1): a prospect's stage, amount and next call are EVENTS and the current value is
  // the latest one (remote_prospects_current). A rep sees their own prospects, their manager (tree) sees them, a peer
  // does not; a peer cannot add events to, or link a call into, what they cannot see; the day plan is the rep's own
  // (no manager read). Recorded first on PGlite 17 (scratchpad replay, 2026-11-22, 20/20); this keeps it on real
  // Postgres.
  results.push(
    await claim(c, "0303 pipeline: latest-event state, append-only, tree visibility, private day plan, no foreign links", async () => {
      const id = (n) => `f3000000-0000-4000-8000-0000000000${n}`;
      const [C, CEO, MGR, REP, PEER, S1, S2] = ["c1", "a1", "a2", "a3", "a4", "b1", "b2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim6 Co')`);
      await c.query(`insert into auth.users (id) values ('${CEO}'),('${MGR}'),('${REP}'),('${PEER}')`);
      await c.query(
        `insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
         ('${CEO}','${C}','CEO',null,'active',null), ('${MGR}','${C}','Member','admin','active','${CEO}'),
         ('${REP}','${C}','Member','staff','active','${MGR}'), ('${PEER}','${C}','Member','staff','active','${CEO}')`
      );
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values
        ('${S1}','${C}','${REP}','phone','2026-11-20T10:00:00Z'), ('${S2}','${C}','${REP}','video','2026-11-21T10:00:00Z')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      const refused = async (sql) => {
        await c.query("savepoint m");
        try {
          await c.query(sql);
          await c.query("release savepoint m");
          return false;
        } catch {
          await c.query("rollback to savepoint m");
          return true;
        }
      };
      await as(REP);
      const P = (await c.query(`insert into remote_prospects (company_id, rep_id, created_by) values ('${C}','${REP}','${REP}') returning id`)).rows[0].id;
      await c.query(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values
        ('${P}','${C}','name','{"text":"Betty"}','${REP}'), ('${P}','${C}','amount','{"amount":1200}','${REP}'),
        ('${P}','${C}','stage','{"status":"open"}','${REP}'), ('${P}','${C}','amount','{"amount":1500}','${REP}')`);
      await c.query(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P}','${S1}','${C}','${REP}')`);
      await c.query(`update remote_prospect_events set value='{"amount":1}' where prospect_id='${P}'`);
      await c.query(`delete from remote_prospect_events where prospect_id='${P}'`);
      await c.query(`insert into remote_day_plans (company_id, rep_id, day, dump) values ('${C}','${REP}','2026-11-22','Call Betty')`);
      const cur = (await c.query(`select name, status, amount, call_count from remote_prospects_current where id='${P}'`)).rows[0];
      must(cur && cur.name === "Betty" && cur.status === "open" && Number(cur.amount) === 1500 && Number(cur.call_count) === 1,
        `current state is not the latest events (or an update/delete landed): ${JSON.stringify(cur)}`);
      must(await refused(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','stage','{"status":"maybe"}','${REP}')`), "a stage other than open/won/lost was stored");

      const sees = async (u, sql) => { await as(u); return (await c.query(sql)).rowCount; };
      const wrong = [];
      for (const [who, u, want] of [["rep", REP, 1], ["manager", MGR, 1], ["peer", PEER, 0]]) {
        const n = await sees(u, `select 1 from remote_prospects_current where id='${P}'`);
        if (n !== want) wrong.push(`prospect as ${who}: ${n}, expected ${want}`);
      }
      for (const [who, u, want] of [["rep", REP, 1], ["manager", MGR, 0]]) {
        const n = await sees(u, `select 1 from remote_day_plans where rep_id='${REP}'`);
        if (n !== want) wrong.push(`day plan as ${who}: ${n}, expected ${want}`);
      }
      must(wrong.length === 0, wrong.join("; "));

      await as(PEER);
      must(await refused(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','stage','{"status":"lost"}','${PEER}')`), "a peer changed a prospect they cannot see");
      const P2 = (await c.query(`insert into remote_prospects (company_id, rep_id, created_by) values ('${C}','${PEER}','${PEER}') returning id`)).rows[0].id;
      must(await refused(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P2}','${S2}','${C}','${PEER}')`), "a peer linked another rep's call into their own pipeline");
      await as(REP);
      must(!(await refused(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P}','${S2}','${C}','${REP}')`)), "the rep could not link their own call (control)");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM 7 — Macro Mode ownership (0304) ────────────────────────────────────────────────────────
  //
  // Macro Mode is the viewer's switch, so a manager sees a rep's call in it. The independent review (2026-11-22) found a
  // manager could link the rep's call into the MANAGER's pipeline (permanently — one row per call, append-only) and use
  // up the rep's checklist review. 0304: a call joins only its own rep's prospect; only the call's rep reviews, once; a
  // prospect is created in one transaction, so a refused call leaves no nameless prospect behind.
  results.push(
    await claim(c, "0304: a call joins only its rep's prospect; only the rep reviews, once; creation is all-or-nothing", async () => {
      const id = (n) => `f4000000-0000-4000-8000-0000000000${n}`;
      const [C, CEO, MGR, REP, S1, S2, B1] = ["c1", "a1", "a2", "a3", "b1", "b2", "d1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim7 Co')`);
      await c.query(`insert into auth.users (id) values ('${CEO}'),('${MGR}'),('${REP}')`);
      await c.query(
        `insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
         ('${CEO}','${C}','CEO',null,'active',null), ('${MGR}','${C}','Member','admin','active','${CEO}'),
         ('${REP}','${C}','Member','staff','active','${MGR}')`
      );
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values
        ('${S1}','${C}','${REP}','phone','2026-11-20T10:00:00Z'), ('${S2}','${C}','${REP}','video','2026-11-21T10:00:00Z')`);
      await c.query(`insert into remote_call_briefs (id, session_id, company_id, rep_id, transcript_version) values ('${B1}','${S1}','${C}','${REP}',1)`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      const refused = async (sql) => {
        await c.query("savepoint o");
        try {
          await c.query(sql);
          await c.query("release savepoint o");
          return false;
        } catch {
          await c.query("rollback to savepoint o");
          return true;
        }
      };
      const count = async (sql) => Number((await c.query(sql)).rows[0].n);

      // The manager, viewing the rep's call: cannot take it into their own pipeline, and nothing is left behind.
      await as(MGR);
      const before = await count(`select count(*) n from remote_prospects where rep_id = '${MGR}'`);
      must(await refused(`select rss_create_prospect('Betty', null, null, null, null, '${S1}')`), "a manager linked the rep's call into the manager's own pipeline");
      must((await count(`select count(*) n from remote_prospects where rep_id = '${MGR}'`)) === before, "a refused create left a nameless prospect behind");
      must(await refused(`insert into remote_checklist_reviews (brief_id, company_id, reviewed_by) values ('${B1}','${C}','${MGR}')`), "a manager used up the rep's checklist review");

      // The rep: creates and links in one call; reviews once; a second review is refused.
      await as(REP);
      const P = (await c.query(`select rss_create_prospect('Betty', 'Acme', 1500, 'Proposal', '2026-11-28', '${S1}') id`)).rows[0].id;
      const cur = (await c.query(`select name, organization, amount, stage_label, next_call_date, call_count from remote_prospects_current where id = '${P}'`)).rows[0];
      must(cur && cur.name === "Betty" && cur.organization === "Acme" && Number(cur.amount) === 1500 && cur.stage_label === "Proposal" && cur.next_call_date === "2026-11-28" && Number(cur.call_count) === 1,
        `rss_create_prospect did not write every first fact: ${JSON.stringify(cur)}`);
      must(await refused(`select rss_create_prospect('Dup', null, null, null, null, '${S1}')`), "a call already in a pipeline was linked again");
      must(!(await refused(`insert into remote_checklist_reviews (brief_id, company_id, reviewed_by) values ('${B1}','${C}','${REP}')`)), "the rep could not review their own checklist");
      must(await refused(`insert into remote_checklist_reviews (brief_id, company_id, reviewed_by) values ('${B1}','${C}','${REP}')`), "a checklist was reviewed twice");

      // A manager's prospect cannot take the rep's other call either, even inserted directly.
      await as(MGR);
      const PM = (await c.query(`select rss_create_prospect('Manager lead') id`)).rows[0].id;
      must(await refused(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${PM}','${S2}','${C}','${MGR}')`), "a rep's call joined a manager's prospect");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM 8 — the coach's-help mark on a chat message is private (0454) ────────────────────────────────────────
  //
  // The mark is for its author and for leaders (a live topic admin, a company admin who isn't removed), never a peer.
  // 0454 reads it through chat_ai_marks(), a security-definer function that restates every read rule on chat_messages;
  // new chat events stop carrying it; the events written before keep it (append-only) behind a restrictive read rule.
  results.push(
    await claim(c, "0454: the AI mark reaches only its author and leaders, in messages and in events", async () => {
      const id = (n) => `f8000000-0000-4000-8000-0000000000${n}`;
      const [C, AUTHOR, PEER, TADMIN, CEO, OUTSIDER, GONE, LEFT, T, M1, M2, E1, E2] =
        ["c1", "a1", "a2", "a3", "a4", "a5", "a6", "a7", "d1", "e1", "e2", "f1", "f2"].map(id);

      // Drift guard (§2.2): chat_ai_marks restates the table's read rules. If one is added or removed, restate it there.
      const readRules = (await c.query(
        `select policyname from pg_policies where schemaname = 'public' and tablename = 'chat_messages' and cmd in ('SELECT', 'ALL') order by 1`
      )).rows.map((r) => r.policyname);
      must(JSON.stringify(readRules) === JSON.stringify(["chat_messages - select", "mfa_required"]),
        `chat_messages' read rules changed (${readRules.join(", ")}): restate them in chat_ai_marks (0454)`);

      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim8 Co')`);
      await c.query(`insert into auth.users (id) values ('${AUTHOR}'),('${PEER}'),('${TADMIN}'),('${CEO}'),('${OUTSIDER}'),('${GONE}'),('${LEFT}')`);
      await c.query(
        `insert into profiles (id, company_id, role, status) values
         ('${AUTHOR}','${C}','Member','active'), ('${PEER}','${C}','Member','active'), ('${TADMIN}','${C}','Member','active'),
         ('${CEO}','${C}','CEO','active'), ('${OUTSIDER}','${C}','CFO','active'), ('${GONE}','${C}','COO','removed'),
         ('${LEFT}','${C}','Member','active')`
      );
      await c.query(`insert into chat_topics (id, company_id, title) values ('${T}','${C}','Harness topic')`);
      await c.query(
        `insert into chat_participants (topic_id, user_id, role, left_at) values
         ('${T}','${AUTHOR}','member',null), ('${T}','${PEER}','member',null), ('${T}','${TADMIN}','admin',null),
         ('${T}','${CEO}','member',null), ('${T}','${GONE}','member',null), ('${T}','${LEFT}','admin',now())`
      );
      await c.query(
        `insert into chat_messages (id, topic_id, company_id, author_id, kind, body, ai_assisted) values
         ('${M1}','${T}','${C}','${AUTHOR}','message','Drafted with help', true),
         ('${M2}','${T}','${C}','${PEER}','message','My own words', false)`
      );
      // Two events as 0012 wrote them, one with the flag set and one without.
      await c.query(
        `insert into events (id, company_id, kind, subject, actor, payload) values
         ('${E1}','${C}','chat.message_posted','chat_message:${M1}','${AUTHOR}', jsonb_build_object('topic_id','${T}','message_id','${M1}','ai_assisted',true,'kind','message')),
         ('${E2}','${C}','chat.message_posted','chat_message:${M2}','${PEER}', jsonb_build_object('topic_id','${T}','message_id','${M2}','ai_assisted',false,'kind','message'))`
      );
      await c.query(`set local session_replication_role = origin`);

      // A new message's event carries no flag (0454 replaced 0012's trigger function).
      await c.query(`insert into chat_messages (topic_id, company_id, author_id, kind, body, ai_assisted) values ('${T}','${C}','${AUTHOR}','message','New, with help', true)`);
      const fresh = (await c.query(`select payload from events where kind = 'chat.message_posted' and actor = '${AUTHOR}' and id <> '${E1}' order by created_at desc limit 1`)).rows[0];
      must(fresh, "a new chat message wrote no event");
      must(!("ai_assisted" in fresh.payload), `a new chat event still carries the mark: ${JSON.stringify(fresh.payload)}`);

      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = async (u, extra = {}) => {
        await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [u]);
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: u, role: "authenticated", ...extra })]);
      };
      const marks = async () => (await c.query(`select chat_ai_marks('${T}') id`)).rows.map((r) => r.id).filter((x) => x === M1);
      const seesOldEvent = async () => Number((await c.query(`select count(*) n from events where id = '${E1}'`)).rows[0].n) === 1;

      const expect = { [AUTHOR]: true, [TADMIN]: true, [CEO]: true, [PEER]: false, [OUTSIDER]: false, [GONE]: false, [LEFT]: false };
      const names = { [AUTHOR]: "the author", [TADMIN]: "a topic admin", [CEO]: "a company admin in the topic", [PEER]: "a peer",
        [OUTSIDER]: "a company admin outside the topic", [GONE]: "a removed company admin", [LEFT]: "a topic admin who left" };
      for (const [u, sees] of Object.entries(expect)) {
        await as(u);
        must((await marks()).length === (sees ? 1 : 0), `chat_ai_marks: ${names[u]} ${sees ? "did not see" : "saw"} the mark`);
      }
      // The old flagged event: the author and leaders read it; a peer does not. A company admin outside the topic is
      // still a leader for the company's event log (the mark is theirs to see; the message body never was in it).
      for (const [u, sees] of [[AUTHOR, true], [TADMIN, true], [CEO, true], [OUTSIDER, true], [PEER, false], [GONE, false], [LEFT, false]]) {
        await as(u);
        must((await seesOldEvent()) === sees, `events: ${names[u]} ${sees ? "could not read" : "read"} the flagged event`);
      }
      // An event without the flag is untouched: a peer still reads it.
      await as(PEER);
      must(Number((await c.query(`select count(*) n from events where id = '${E2}'`)).rows[0].n) === 1, "an unflagged chat event was hidden");

      // mfa_required, restated in the function: a session that still owes a code sees no mark, even the author.
      await as(AUTHOR, { app_metadata: { mfa: "true" }, aal: "aal1" });
      must((await marks()).length === 0, "chat_ai_marks ignored the sign-in-code rule");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM 9 — a rep's own goal for today (0455) ─────────────────────────────────────────────────────────────────
  //
  // Founder picker 2026-12-08, "Rep sets today only": a rep records a goal for today, for themselves; each choice is a
  // row (append-only); a same-company admin reads it, a peer does not.
  results.push(
    await claim(c, "0455: a rep sets only their own goal, only near today; peers can't read it; it can't be edited", async () => {
      const id = (n) => `f9000000-0000-4000-8000-0000000000${n}`;
      const [C, REP, PEER, CEO] = ["c1", "a1", "a2", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim9 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}'),('${PEER}'),('${CEO}')`);
      await c.query(
        `insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
         ('${CEO}','${C}','CEO',null,'active',null), ('${REP}','${C}','Member','staff','active','${CEO}'),
         ('${PEER}','${C}','Member','staff','active','${CEO}')`
      );
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      const refused = async (sql) => {
        await c.query("savepoint o");
        try {
          await c.query(sql);
          await c.query("release savepoint o");
          return false;
        } catch {
          await c.query("rollback to savepoint o");
          return true;
        }
      };
      const today = "(now() at time zone 'utc')::date";
      const n = async () => Number((await c.query(`select count(*) n from rep_day_goal_choices where rep_id = '${REP}'`)).rows[0].n);

      await as(REP);
      must(!(await refused(`insert into rep_day_goal_choices (rep_id, company_id, local_date, sales_goal) values ('${REP}','${C}',${today},3)`)), "a rep could not set their own goal for today");
      must(!(await refused(`insert into rep_day_goal_choices (rep_id, company_id, local_date, sales_goal) values ('${REP}','${C}',${today},5)`)), "a rep could not change their mind (a second row)");
      must(await refused(`insert into rep_day_goal_choices (rep_id, company_id, local_date, sales_goal) values ('${PEER}','${C}',${today},9)`), "a rep set another rep's goal");
      must(await refused(`insert into rep_day_goal_choices (rep_id, company_id, local_date, sales_goal) values ('${REP}','${C}',${today} + 7,3)`), "a rep set a goal for next week");
      must(await refused(`insert into rep_day_goal_choices (rep_id, company_id, local_date, sales_goal) values ('${REP}','${C}',${today},0)`), "a zero goal was accepted");
      must((await n()) === 2, "the rep does not see their own two choices");
      await c.query(`update rep_day_goal_choices set sales_goal = 99 where rep_id = '${REP}'`);
      await c.query(`delete from rep_day_goal_choices where rep_id = '${REP}'`);
      must((await n()) === 2, "a choice was edited or deleted");
      must(Number((await c.query(`select count(*) n from rep_day_goal_choices where rep_id = '${REP}' and sales_goal = 99`)).rows[0].n) === 0, "a choice was rewritten");

      await as(PEER);
      must((await n()) === 0, "a peer read another rep's goal");
      await as(CEO);
      must((await n()) === 2, "the company admin can't read the rep's goal");
      await c.query(`reset role`);
      // As the table's owner (RLS skipped, as the service role is): only the no-update / no-delete rules stand here.
      await c.query(`update rep_day_goal_choices set sales_goal = 99 where rep_id = '${REP}'`);
      await c.query(`delete from rep_day_goal_choices where rep_id = '${REP}'`);
      must((await n()) === 2, "the owner deleted a choice: the no-delete rule is gone");
      must(Number((await c.query(`select count(*) n from rep_day_goal_choices where rep_id = '${REP}' and sales_goal = 99`)).rows[0].n) === 0, "the owner rewrote a choice: the no-update rule is gone");
    })
  );

  // ── CLAIM 10 — erasure deletes the deal and account briefs that name the customer (0456) ─────────────────────────────
  //
  // §3.1.1 point 2: erasure deletes "stored text derived from them (AI summaries ...)". A deal or account brief can name
  // a customer whose identifier is on no confirmed call; 0456 deletes every such brief in the company, and only those.
  results.push(
    await claim(c, "0456: erasure deletes exactly the briefs that name the customer, in that company, once", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000000${n}`;
      const [C, C2, ADM, P1, P2, A1, PX, R1, R2] = ["c1", "c2", "a1", "b1", "b2", "d1", "b3", "e1", "e2"].map(id);
      const hash = "a".repeat(64);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim10 Co'),('${C2}','Claim10 Other')`);
      await c.query(`insert into auth.users (id) values ('${ADM}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ADM}','${C}','CEO','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P1}','${C}','${ADM}','${ADM}'),('${P2}','${C}','${ADM}','${ADM}'),('${PX}','${C2}','${ADM}','${ADM}')`);
      await c.query(`insert into accounts (id, company_id, created_by) values ('${A1}','${C}','${ADM}')`);
      const brief = (who) => JSON.stringify({ summary: `Spoke with ${who} about the roof.` }).replace(/'/g, "''");
      await c.query(`insert into deal_briefs (company_id, prospect_id, basis, brief, created_by) values
        ('${C}','${P1}','b1','${brief("Betty Ross")}','${ADM}'), ('${C}','${P2}','b2','${brief("Sam Lee")}','${ADM}'),
        ('${C2}','${PX}','b3','${brief("Betty Ross")}','${ADM}')`);
      await c.query(`insert into account_briefs (company_id, account_id, basis, session_ids, brief, created_by) values
        ('${C}','${A1}','b4', array['${id("f1")}']::uuid[], '${brief("BETTY ROSS")}','${ADM}')`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values
        ('${R1}','${C}','${ADM}','client_label','${hash}','B…s'), ('${R2}','${C2}','${ADM}','client_label','${hash}','B…s')`);
      await c.query(`set local session_replication_role = origin`);
      const count = async (t, co) => Number((await c.query(`select count(*) n from ${t} where company_id = '${co}'`)).rows[0].n);

      // Outside erasure the append-only rules hold: a plain delete removes nothing.
      await c.query(`delete from deal_briefs where company_id = '${C}'`);
      must((await count("deal_briefs", C)) === 2, "a plain delete removed a brief outside erasure");

      const found = (await c.query(`select entity, subject_id from rss_erasure_brief_matches('${C}','client_label','betty ross') order by entity`)).rows;
      must(found.length === 2 && found[0].entity === "account" && found[1].subject_id === P1, "find did not list exactly the deal and account briefs naming her");

      const n = Number((await c.query(`select rss_erase_brief_mentions('${C}','${R1}','client_label','betty ross','${ADM}', true) n`)).rows[0].n);
      must(n === 2, `deleted ${n} briefs, expected 2`);
      must((await count("deal_briefs", C)) === 1, "the brief that doesn't name her was deleted, or hers was kept");
      must((await count("account_briefs", C)) === 0, "the account brief naming her (in capitals) was kept");
      must((await count("deal_briefs", C2)) === 1, "another company's brief was deleted");
      must(Number((await c.query(`select count(*) n from erasure_completions where request_id = '${R1}'`)).rows[0].n) === 1, "p_complete did not record the completion");

      let threw = false;
      await c.query("savepoint e");
      try { await c.query(`select rss_erase_brief_mentions('${C}','${R1}','client_label','betty ross','${ADM}', false)`); } catch { threw = true; }
      await c.query(threw ? "rollback to savepoint e" : "release savepoint e");
      must(threw, "a request already carried out ran again");
      threw = false;
      await c.query("savepoint e");
      try { await c.query(`select rss_erase_brief_mentions('${C}','${R2}','client_label','betty ross','${ADM}', false)`); } catch { threw = true; }
      await c.query(threw ? "rollback to savepoint e" : "release savepoint e");
      must(threw, "another company's request erased in this company");
      must((await c.query(`select coalesce(current_setting('rss.erasure', true), '') v`)).rows[0].v !== 'on', "rss.erasure was left on");
    })
  );

  // ── CLAIM — erasure matches a name or email as a whole word (0514) ──────────────────────────────────────────────
  //
  // §3.1.1(2): that customer's data and nothing else. Erasing "Ed" must not delete the briefs that say "need"; a replace
  // keeps the space around the name; an email inside a longer address isn't hers; a phone inside a longer number isn't.
  results.push(
    await claim(c, "0514: a short client name erases only where it stands as a word; other words keep their text", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000514${n}`;
      const [C, ADM, P1, P2, P3, R1] = ["c1", "a1", "b1", "b2", "b3", "e1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0514 Co')`);
      await c.query(`insert into auth.users (id) values ('${ADM}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ADM}','${C}','CEO','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P1}','${C}','${ADM}','${ADM}'),('${P2}','${C}','${ADM}','${ADM}'),('${P3}','${C}','${ADM}','${ADM}')`);
      const brief = (t) => JSON.stringify({ summary: t }).replace(/'/g, "''");
      await c.query(`insert into deal_briefs (company_id, prospect_id, basis, brief, created_by) values
        ('${C}','${P1}','b1','${brief("Spoke with Ed about the roof.")}','${ADM}'),
        ('${C}','${P2}','b2','${brief("They need it tomorrow; edges are fine.")}','${ADM}'),
        ('${C}','${P3}','b3','${brief("Ed.")}','${ADM}')`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${ADM}','client_label','${"b".repeat(64)}','E…')`);
      await c.query(`set local session_replication_role = origin`);
      const found = (await c.query(`select subject_id from rss_erasure_brief_matches('${C}','client_label','ed') order by 1`)).rows.map((r) => r.subject_id);
      must(found.length === 2 && !found.includes(P2), `find listed ${JSON.stringify(found)}; "need" / "edges" were taken for Ed`);
      const n = Number((await c.query(`select rss_erase_brief_mentions('${C}','${R1}','client_label','ed','${ADM}', true) n`)).rows[0].n);
      must(n === 2, `erased ${n} briefs, expected the 2 naming Ed`);
      must((await c.query(`select 1 from deal_briefs where prospect_id = '${P2}'`)).rows.length === 1, "the brief saying need / edges was deleted");
      const pat = (k, v) => c.query(`select rss_erasure_text_pattern('${k}','${v}') p`).then((r) => r.rows[0].p);
      const edPat = await pat("client_label", "Ed");
      must((await c.query(`select regexp_replace('Call Ed, then ed.', $1, '[removed]', 'gi') v`, [edPat])).rows[0].v === "Call [removed], then [removed].", "a replace took the punctuation or spaces around the name");
      const mail = await pat("email", "jo@acme.com");
      must((await c.query(`select 'write to jo@acme.com today' ~* $1 a, 'write to bjo@acme.com' ~* $1 b`, [mail])).rows[0].a === true, "her email wasn't found");
      must((await c.query(`select 'write to bjo@acme.com' ~* $1 b`, [mail])).rows[0].b === false, "a longer address was taken for hers");
      const phone = await pat("phone", "555-010-0123");
      must((await c.query(`select 'call (555) 010-0123 now' ~* $1 a, 'ref 55501001234' ~* $1 b, '+1 555 010 0123' ~* $1 c`, [phone])).rows[0].a === true, "her phone wasn't found");
      const pr = (await c.query(`select 'ref 55501001234' ~* $1 b, '+1 555 010 0123' ~* $1 c`, [phone])).rows[0];
      must(pr.b === false && pr.c === true, `phone in a longer number matched=${pr.b}; with a country code matched=${pr.c}`);
    })
  );

  // ── CLAIM — erasure finds and blanks the customer's name in a deal's playbook notes, AI fields, Engage notes (0516) ─
  //
  // §3.1.1(2): erasing "Jane Doe" by name reaches text a person or the AI wrote about a deal, even when no erased call
  // reaches the deal. The admin sees each before confirming; the words go, the rows stay; text not naming her stays.
  results.push(
    await claim(c, "0516: erasure by name blanks a deal's playbook notes, AI field answers and Engage notes naming the customer, only those", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000516${n}`;
      const [C, U, P, EN, CT, FL, R1] = ["c1", "a1", "b1", "d1", "e1", "f1", "e9"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0516 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${U}','${U}')`);
      const PB = (await c.query(`insert into deal_playbooks (company_id, key, name, elements, actor_id) values ('${C}','bant','BANT','[{"letter":"B","name":"Budget","question":"Money?"}]','${U}') returning id`)).rows[0].id;
      await c.query(`insert into deal_element_notes (company_id, prospect_id, playbook_id, element, action, note, ai, actor_id) values
        ('${C}','${P}',${PB},0,'write','Jane Doe is the champion',null,'${U}'),
        ('${C}','${P}',${PB},1,'ai_suggest',null,'{"answer":"Jane Doe signs","cites":[]}','${U}'),
        ('${C}','${P}',${PB},2,'write','Budget is 10k',null,'${U}')`);
      await c.query(`insert into deal_ai_field_values (company_id, prospect_id, field_id, field_type, action, value, actor_id) values
        ('${C}','${P}','dm','text','write','{"text":"Decision maker: Jane Doe"}','${U}'),
        ('${C}','${P}','seats','number','write','{"number":12}','${U}')`);
      await c.query(`insert into engage_enrolments (id, company_id, flow_id, prospect_id, contact_id, rep_id, created_by) values ('${EN}','${C}','${FL}','${P}','${CT}','${U}','${U}')`);
      await c.query(`insert into engage_activities (company_id, enrolment_id, step_index, action, note, actor_id) values
        ('${C}','${EN}',0,'complete_step','Left Jane Doe a voicemail','${U}'), ('${C}','${EN}',1,'complete_step','No answer','${U}')`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${U}','client_label','${"c".repeat(64)}','J…e')`);
      await c.query(`set local session_replication_role = origin`);
      const found = (await c.query(`select entity from rss_erasure_brief_matches('${C}','client_label','jane doe') order by 1`)).rows.map((r) => r.entity);
      must(JSON.stringify(found) === JSON.stringify(["ai_field", "engage_note", "playbook_note", "playbook_note"]), `find listed ${JSON.stringify(found)}`);
      const n = Number((await c.query(`select rss_erase_brief_mentions('${C}','${R1}','client_label','jane doe','${U}', true) n`)).rows[0].n);
      must(n === 4, `blanked ${n}, expected 4`);
      const notes = (await c.query(`select element, note, ai->>'answer' a from deal_element_notes where prospect_id = '${P}' order by element`)).rows;
      must(notes[0].note === "[erased]" && notes[1].a === "[erased]" && notes[2].note === "Budget is 10k", `playbook notes: ${JSON.stringify(notes)}`);
      const fields = (await c.query(`select field_id, value from deal_ai_field_values where prospect_id = '${P}' order by field_id`)).rows;
      must(fields[0].value.text === "[erased]" && fields[1].value.number === 12, `AI fields: ${JSON.stringify(fields)}`);
      const acts = (await c.query(`select note from engage_activities where enrolment_id = '${EN}' order by step_index`)).rows.map((r) => r.note);
      must(acts[0] === "[erased]" && acts[1] === "No answer", `Engage notes: ${JSON.stringify(acts)}`);
      must((await c.query(`select count(*) n from deal_element_notes where prospect_id = '${P}'`)).rows[0].n === "3", "a playbook row was deleted, not blanked");
      must((await c.query(`select coalesce(current_setting('rss.erasure', true), '') v`)).rows[0].v !== 'on', "rss.erasure was left on");
    })
  );

  // ── CLAIM — membership is admin-managed; joining another company starts clean (0518) ──────────────────────────
  //
  // A signed-in user can't change their own status or removed_at (a removed member can't let themselves back in).
  // accept_invitation from another company clears the Sales Coach role, support-agent flag and manager held there,
  // and refuses the only admin of a team that still has other members.
  results.push(
    await claim(c, "0518: status is not self-settable; an invite from another company starts clean and never orphans a team", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000518${n}`;
      const [A, B, D, X, BOSS, MATE, SOLO, ADM] = ["a1", "b1", "d1", "e1", "e2", "e3", "e4", "e5"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${A}','Claim 0518 A'), ('${B}','Claim 0518 B'), ('${D}','Claim 0518 D')`);
      await c.query(`insert into auth.users (id, email) values ('${X}','x@c518.test'), ('${BOSS}','boss@c518.test'), ('${MATE}','mate@c518.test'), ('${SOLO}','solo@c518.test'), ('${ADM}','adm@c518.test')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, is_support_agent, status, manager_id, removed_at) values
        ('${ADM}','${A}','CEO',null,false,'active',null,null),
        ('${X}','${B}','Member','admin',true,'removed','${BOSS}',now()),
        ('${BOSS}','${B}','CEO',null,false,'active',null,null),
        ('${MATE}','${B}','Member',null,false,'active','${BOSS}',null),
        ('${SOLO}','${D}','CEO','admin',false,'active',null,null)`);
      await c.query(`insert into team_invitations (company_id, email, role, code, invited_by) values
        ('${A}','x@c518.test','Member','c518x','${ADM}'), ('${A}','boss@c518.test','Member','c518boss','${ADM}'), ('${A}','solo@c518.test','Member','c518solo','${ADM}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select, update on all tables in schema public to authenticated`);
      const as = async (uid, sql) => {
        await c.query("savepoint m");
        await c.query(`set local role authenticated`);
        await c.query(`set local "request.jwt.claim.sub" = '${uid}'`);
        let err = null;
        try { await c.query(sql); } catch (e) { err = String(e?.message ?? e); }
        if (err) await c.query("rollback to savepoint m");
        await c.query(`reset role`);
        if (!err) await c.query("release savepoint m");
        return err;
      };
      const st = async (u) => (await c.query(`select company_id, role, sales_coach_role, is_support_agent, status, manager_id, removed_at from profiles where id = '${u}'`)).rows[0];
      // 1. A removed member's own update leaves them removed — whether RLS hides the row or the guard refuses it.
      await as(X, `update profiles set status = 'active', removed_at = null`);
      await as(X, `update profiles set status = 'active' where id = '${X}'`);
      must((await st(X)).status === "removed", "a removed member set themselves active");
      // An active member can't change their own status either (the guard, not RLS).
      const e1 = await as(MATE, `update profiles set status = 'removed' where id = '${MATE}'`);
      must(e1 && /status is admin-managed/.test(e1), `an active member changed their own status (err=${e1})`);
      must((await st(MATE)).status === "active", "status changed");
      // 2. Accepting an invite from another company: lands as the invite's role, active, with nothing from B.
      const accept = async (uid, code) => {
        await c.query("savepoint i");
        await c.query(`set local "request.jwt.claim.sub" = '${uid}'`);
        let err = null;
        try { await c.query(`select accept_invitation('${code}', null)`); } catch (e) { err = String(e?.message ?? e); }
        if (err) await c.query("rollback to savepoint i"); else await c.query("release savepoint i");
        return err;
      };
      must((await accept(X, "c518x")) === null, "the invite could not be accepted");
      const x = await st(X);
      must(x.company_id === A && x.role === "Member" && x.status === "active" && x.removed_at === null, `joined: ${JSON.stringify(x)}`);
      must(x.sales_coach_role === null && x.is_support_agent === false && x.manager_id === null, `carried B's powers: ${JSON.stringify(x)}`);
      // 3. B's only admin, with a teammate still there, is refused — B keeps its admin.
      const e3 = await accept(BOSS, "c518boss");
      must(e3 && /only admin of your current team/.test(e3), `B's only admin left B (err=${e3})`);
      must((await st(BOSS)).company_id === B, "B lost its admin");
      // 4. The admin of a company of one may join (nobody is left behind), and starts clean.
      must((await accept(SOLO, "c518solo")) === null, "a solo company's admin could not join");
      const so = await st(SOLO);
      must(so.company_id === A && so.role === "Member" && so.sales_coach_role === null, `solo joined: ${JSON.stringify(so)}`);
    })
  );

  // ── CLAIM — erasure by name reaches a deal's to-dos (0517) ──────────────────────────────────────────────────────
  //
  // §3.1.1(2): "Send Jane Doe the quote" on a deal no erased call reaches. Found before confirming; blanked like every
  // erase path blanks a to-do; its task.created event loses the words (0515); a to-do not naming her keeps its title.
  results.push(
    await claim(c, "0517: erasure by name lists and blanks a deal's to-dos naming the customer, and their event titles", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000517${n}`;
      const [C, U, P, T1, T2, E1, R1] = ["c1", "a1", "b1", "d1", "d2", "e1", "e9"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0517 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${U}','${U}')`);
      await c.query(`insert into tasks (id, company_id, title, description, status, assignee_user_id, assignee) values
        ('${T1}','${C}','Send the quote','Jane Doe asked for it by Friday','To Do','${U}','U'), ('${T2}','${C}','Book the demo',null,'To Do','${U}','U')`);
      await c.query(`insert into remote_prospect_tasks (prospect_id, task_id, company_id, created_by) values ('${P}','${T1}','${C}','${U}'), ('${P}','${T2}','${C}','${U}')`);
      await c.query(`insert into events (id, company_id, kind, subject, actor, payload) values
        ('${E1}','${C}','task.created','task:${T1}','${U}', '{"title":"Send the quote","description":"Jane Doe asked for it by Friday","status":"To Do"}')`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${U}','client_label','${"c".repeat(64)}','J…e')`);
      await c.query(`set local session_replication_role = origin`);
      const found = (await c.query(`select entity, subject_id from rss_erasure_brief_matches('${C}','client_label','jane doe')`)).rows;
      must(found.length === 1 && found[0].entity === "deal_todo" && found[0].subject_id === P, `find listed ${JSON.stringify(found)}`);
      const n = Number((await c.query(`select rss_erase_brief_mentions('${C}','${R1}','client_label','jane doe','${U}', true) n`)).rows[0].n);
      must(n === 1, `blanked ${n}, expected 1`);
      const ts = (await c.query(`select id, title, description, status from tasks where id in ('${T1}','${T2}') order by title`)).rows;
      const t1 = ts.find((t) => t.id === T1), t2 = ts.find((t) => t.id === T2);
      must(t1.title === "To-do (details erased on request)" && t1.description === null && t1.status === "To Do", `to-do: ${JSON.stringify(t1)}`);
      must(t2.title === "Book the demo", "a to-do not naming her was blanked");
      const ev = (await c.query(`select payload from events where id = '${E1}'`)).rows[0].payload;
      must(ev.description === "[erased]" && ev.status === "To Do", `event: ${JSON.stringify(ev)}`);
      must((await c.query(`select count(*) n from rss_erasure_brief_matches('${C}','client_label','jane doe')`)).rows[0].n === "0", "the blanked to-do is still listed");
      must((await c.query(`select coalesce(current_setting('rss.erasure', true), '') v`)).rows[0].v !== 'on', "rss.erasure was left on");
    })
  );

  // ── CLAIM — erasure takes a blanked to-do's title out of the event log (0515) ──────────────────────────────────
  //
  // §3.1.1(2): a to-do title erasure blanks ("Send Jane Smith the quote") also lived in its task.created event and its
  // signals. Under erasure, a title change scrubs them; outside erasure nothing in the log changes; other tasks keep theirs.
  results.push(
    await claim(c, "0515: erasing a to-do's title scrubs it from its events and signals, and only then", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000515${n}`;
      const [C, U, T1, T2, E1, E2] = ["c1", "a1", "b1", "b2", "d1", "d2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0515 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into tasks (id, company_id, title, status, assignee_user_id, assignee) values ('${T1}','${C}','Send Jane Smith the quote','To Do','${U}','U'), ('${T2}','${C}','Book the demo','To Do','${U}','U')`);
      await c.query(`insert into events (id, company_id, kind, subject, actor, payload) values
        ('${E1}','${C}','task.created','task:${T1}','${U}', '{"title":"Send Jane Smith the quote","status":"To Do"}'),
        ('${E2}','${C}','task.created','task:${T2}','${U}', '{"title":"Book the demo","status":"To Do"}')`);
      await c.query(`insert into signals (company_id, kind, source, payload) values ('${C}','task_created','task:${T1}','{"title":"Send Jane Smith the quote"}')`);
      await c.query(`set local session_replication_role = origin`);
      const title = async (e) => (await c.query(`select payload->>'title' t from events where id = '${e}'`)).rows[0].t;
      // Outside erasure: a renamed to-do leaves its history alone (the log is append-only).
      await c.query(`update tasks set title = 'Send the quote' where id = '${T1}'`);
      must((await title(E1)) === "Send Jane Smith the quote", "a plain rename changed the event log");
      await c.query(`select set_config('rss.erasure', 'on', true)`);
      await c.query(`update tasks set title = 'To-do (details erased on request)', description = null where id = '${T1}'`);
      await c.query(`select set_config('rss.erasure', '', true)`);
      must((await title(E1)) === "[erased]", `the to-do's event still says ${await title(E1)}`);
      must((await c.query(`select payload->>'status' s from events where id = '${E1}'`)).rows[0].s === "To Do", "the event lost more than the words");
      must((await c.query(`select payload->>'title' t from signals where source = 'task:${T1}'`)).rows[0].t === "[erased]", "the to-do's signal kept the title");
      must((await title(E2)) === "Book the demo", "another to-do's event was scrubbed");
    })
  );

  // ── CLAIM 11 — moving a deal to another rep (0457) ───────────────────────────────────────────────────────────────────
  //
  // Revenue R13 (founder picker 2026-12-08): a move is an append-only event and the deal's rep is derived from it. Who
  // sees the deal, who may link calls to it, its open to-dos and its split follow the new rep; the opener stays on record.
  results.push(
    await claim(c, "0457: a moved deal follows its new rep; the old rep loses it; the move is append-only", async () => {
      const id = (n) => `fb000000-0000-4000-8000-0000000000${n}`;
      const [C, C2, CEO, MGR1, MGR2, REP, NEW, GONE, P, S3, S4, T1, T2, X1, X2, P2] = ["c1", "c2", "a0", "a1", "a2", "a3", "a4", "a5", "b1", "d3", "d4", "e1", "e2", "a7", "a8", "b2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim11 Co'),('${C2}','Claim11 Other')`);
      await c.query(`insert into auth.users (id) values ('${CEO}'),('${MGR1}'),('${MGR2}'),('${REP}'),('${NEW}'),('${GONE}'),('${X1}'),('${X2}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id, full_name) values
        ('${CEO}','${C}','CEO',null,'active',null,'Ceo'), ('${MGR1}','${C}','Member','admin','active','${CEO}','Max'),
        ('${MGR2}','${C}','Member','admin','active','${CEO}','Rae'), ('${REP}','${C}','Member','staff','active','${MGR1}','Old Rep'),
        ('${NEW}','${C}','Member','staff','active','${MGR2}','New Rep'), ('${GONE}','${C}','Member','staff','removed','${MGR1}','Gone'),
        ('${X1}','${C2}','Member','staff','active',null,'Xia'), ('${X2}','${C2}','Member','staff','active',null,'Xan')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values
        ('${S3}','${C}','${NEW}','phone','2026-12-01T10:00:00Z'), ('${S4}','${C}','${REP}','phone','2026-12-01T11:00:00Z')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}'),('${P2}','${C2}','${X1}','${X1}')`);
      await c.query(`insert into tasks (id, company_id, title, status, assignee_user_id, assignee) values
        ('${T1}','${C}','Send quote','To Do','${REP}','Old Rep'), ('${T2}','${C}','Intro call','Completed','${REP}','Old Rep')`);
      await c.query(`insert into remote_prospect_tasks (prospect_id, task_id, company_id, created_by) values ('${P}','${T1}','${C}','${REP}'),('${P}','${T2}','${C}','${REP}')`);
      await c.query(`insert into deal_splits (company_id, prospect_id, shares, set_by) values ('${C}','${P}','[{"user_id":"${REP}","pct":60},{"user_id":"${MGR1}","pct":40}]','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint m");
        try { await c.query(sql); await c.query("release savepoint m"); return false; } catch { await c.query("rollback to savepoint m"); return true; }
      };

      // Signed in from here on: the move runs as the caller.
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);

      // Who may move: not the rep, not a manager outside the new rep's tree; an admin over both, yes.
      await as(REP);
      must(await refused(`select rss_move_deal('${P}','${NEW}')`), "a rep moved their own deal");
      await as(MGR1);
      must(await refused(`select rss_move_deal('${P}','${NEW}')`), "a manager moved a deal to a rep outside their tree");
      // A company with no reporting tree (everyone passes the tree check): a rep is still refused — only admins move deals.
      await as(X1);
      must(await refused(`select rss_move_deal('${P2}','${X2}')`), "a rep in a company without a tree moved their deal");
      await as(CEO);
      must(await refused(`select rss_move_deal('${P}','${REP}')`), "a move to the deal's own rep was accepted");
      must(await refused(`select rss_move_deal('${P}','${GONE}')`), "a move to a removed member was accepted");
      const moved = Number((await c.query(`select rss_move_deal('${P}','${NEW}') n`)).rows[0].n);
      must(moved === 1, `moved ${moved} to-dos, expected the 1 open one`);
      await c.query(`reset role`);
      const tasks = (await c.query(`select id, assignee_user_id, assignee from tasks where id in ('${T1}','${T2}')`)).rows;
      must(tasks.find((t) => t.id === T1).assignee_user_id === NEW && tasks.find((t) => t.id === T1).assignee === "New Rep", "the open to-do didn't move");
      must(tasks.find((t) => t.id === T2).assignee_user_id === REP, "a finished to-do moved");
      const split = (await c.query(`select shares from deal_splits where prospect_id='${P}' order by id desc limit 1`)).rows[0].shares;
      must(split.length === 2 && split.some((x) => x.user_id === NEW && x.pct === 60) && split.some((x) => x.user_id === MGR1 && x.pct === 40), `split not carried over: ${JSON.stringify(split)}`);
      must((await c.query(`select rep_id from remote_prospects where id='${P}'`)).rows[0].rep_id === REP, "the opener was overwritten");
      must((await c.query(`select rep_id from remote_prospects_current where id='${P}'`)).rows[0].rep_id === NEW, "the view doesn't show the new rep");
      const mv = (await c.query(`select from_rep, to_rep, moved_by, todos_moved from deal_rep_moves where prospect_id='${P}'`)).rows;
      must(mv.length === 1 && mv[0].from_rep === REP && mv[0].moved_by === CEO && mv[0].todos_moved === 1, `move not recorded as made: ${JSON.stringify(mv)}`);

      // The record can't be edited or removed.
      await c.query(`update deal_rep_moves set to_rep='${REP}' where prospect_id='${P}'`);
      await c.query(`delete from deal_rep_moves where prospect_id='${P}'`);
      must((await c.query(`select to_rep from deal_rep_moves where prospect_id='${P}'`)).rows.map((r) => r.to_rep).join() === NEW, "a move was edited or deleted");
      await c.query(`set local role authenticated`);

      // Who sees it now, and who may link calls.
      const wrong = [];
      for (const [who, u, want] of [["new rep", NEW, 1], ["new rep's manager", MGR2, 1], ["old rep", REP, 0], ["old rep's manager", MGR1, 0], ["CEO", CEO, 1]]) {
        await as(u);
        const n = (await c.query(`select 1 from remote_prospects_current where id='${P}'`)).rowCount;
        if (n !== want) wrong.push(`${who} sees ${n}, expected ${want}`);
      }
      must(wrong.length === 0, wrong.join("; "));
      await as(NEW);
      must((await c.query(`select 1 from deal_rep_moves where prospect_id='${P}'`)).rowCount === 1, "the new rep can't read the move");
      must(!(await refused(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P}','${S3}','${C}','${NEW}')`)), "the new rep couldn't link their own call");
      must(await refused(`select rss_move_deal('${P}','${MGR1}')`), "the new rep (not an admin) moved the deal on");
      await as(REP);
      must(await refused(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P}','${S4}','${C}','${REP}')`), "the old rep linked a new call to a deal no longer theirs");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — a removed member belongs to no company (0458) ────────────────────────────────────────
  //
  // auth_company_id() is the tenant key behind nearly every RLS policy. Before 0458 it ignored profiles.status, so a
  // removed member kept their company's data. Run as an active member and a removed one of the same company.
  results.push(
    await claim(c, "a removed member reads nothing of their former company, not even their own profile or scores (0458, 0459, 0519)", async () => {
      const C = "a0000000-0000-4000-8000-000000000458", ACT = "d0000000-0000-4000-8000-000000000458", GONE = "d0000000-0000-4000-8000-000000000459";
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into auth.users (id) values ('${ACT}'),('${GONE}')`);
      await c.query(`insert into companies (id, name) values ('${C}','Harness Co 458')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ACT}','${C}','Member','active'),('${GONE}','${C}','Member','removed')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      await as(ACT);
      must((await c.query(`select auth_company_id() id`)).rows[0].id === C, "an active member has no company");
      must((await c.query(`select 1 from companies where id='${C}'`)).rowCount === 1, "an active member can't read their company");
      await as(GONE);
      must((await c.query(`select auth_company_id() id`)).rows[0].id === null, "a removed member still resolves to their company");
      must((await c.query(`select 1 from companies where id='${C}'`)).rowCount === 0, "a removed member can still read their former company");
      // 0459: not even their own profile row (routes read the caller's company from it, then use the service role).
      must((await c.query(`select company_id from profiles where id='${GONE}'`)).rowCount === 0, "a removed member can still read their own profile (and its company_id)");
      // 0519: nor their own coaching data through rss_can_view_rep's self branch.
      must((await c.query(`select rss_can_view_rep('${GONE}','${GONE}') v`)).rows[0].v === false, "a removed member can still view their own rep data (0519)");
      await as(ACT);
      must((await c.query(`select rss_can_view_rep('${ACT}','${ACT}') v`)).rows[0].v === true, "an active member can't view their own rep data");
      must((await c.query(`select company_id from profiles where id='${ACT}'`)).rows[0]?.company_id === C, "an active member can't read their own profile");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — internal DEFINER helpers aren't client-callable (0460) ───────────────────────────────
  //
  // Revoking "from authenticated, anon" leaves PUBLIC's EXECUTE in place, which both roles inherit (0122/0183 did
  // exactly that). has_function_privilege follows inheritance, so it sees what a PostgREST call would.
  results.push(
    await claim(c, "internal DEFINER helpers are not executable by anon or authenticated (0460)", async () => {
      const fns = [
        "fin_get_rate(uuid, character, character, date)", "fin_account_by_code(uuid, text)", "fin_approval_limit_for(uuid, uuid)",
        "fin_mileage_rate_for(uuid, date, text)", "fin_per_diem_rate_for(uuid, date, text)", "fin_obe_account(uuid)",
        "fin_inventory_accounts(uuid)", "fin_post_system_entry(uuid, date, uuid, text, text, jsonb)", "run_task_overrun_sweep(integer)",
        "emit_task_overran_event(uuid)", "fin_record_report_delivery(uuid, text, text, integer)",
        "count_user_casual_uploads_today(uuid)", "recompute_file_classification(uuid)",
      ];
      const open = [];
      for (const f of fns) {
        const r = (await c.query(`select to_regprocedure('public.' || $1) p`, [f])).rows[0].p;
        if (!r) continue;
        const g = (await c.query(`select has_function_privilege('anon', $1::regprocedure, 'execute') a, has_function_privilege('authenticated', $1::regprocedure, 'execute') u, has_function_privilege('service_role', $1::regprocedure, 'execute') s`, [`public.${f}`])).rows[0];
        if (g.a || g.u) open.push(`${f}${g.a ? " anon" : ""}${g.u ? " authenticated" : ""}`);
        if (!g.s) open.push(`${f} lost service_role`);
      }
      must(open.length === 0, `still client-callable (or service role lost): ${open.join("; ")}`);
    })
  );

  // ── CLAIM — competitors on a deal's calls, and the two new warning kinds (0461) ───────────────────
  //
  // rss_deal_signals.competitors reads each call's LATEST intel event (as Market does): a competitor dropped by a newer
  // intel run must not come back. Names are case-insensitive, newest first. The nightly snapshot accepts the two new
  // warning kinds and still refuses an unknown one.
  results.push(
    await claim(c, "0461: deal competitors come from each call's latest intel; snapshots accept the new warnings", async () => {
      const id = (n) => `fc000000-0000-4000-8000-0000000004${n}`;
      const [C, REP, S1, S2, P] = ["c1", "a1", "d1", "d2", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0461 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values
        ('${S1}','${C}','${REP}','phone','2026-12-01T10:00:00Z'), ('${S2}','${C}','${REP}','phone','2026-12-05T10:00:00Z')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P}','${S1}','${C}','${REP}'),('${P}','${S2}','${C}','${REP}')`);
      // Call 1: an older intel run named "Dropped Co"; the newer run on the same call names "Rival" only.
      // Call 2: names "rival" (same competitor, other case) and "Second".
      await c.query(`insert into events (company_id, kind, subject, payload, created_at) values
        ('${C}','coach.session_intel_generated','sales_session:${S1}','{"intel":{"competitors":["Dropped Co"]}}','2026-12-01T11:00:00Z'),
        ('${C}','coach.session_intel_generated','sales_session:${S1}','{"intel":{"competitors":["Rival"]}}','2026-12-01T12:00:00Z'),
        ('${C}','coach.session_intel_generated','sales_session:${S2}','{"intel":{"competitors":["rival","Second","  "]}}','2026-12-05T11:00:00Z')`);
      const got = (await c.query(`select competitors from rss_deal_signals(array['${P}']::uuid[])`)).rows[0].competitors;
      const names = got.map((x) => x.name.toLowerCase()).sort();
      must(JSON.stringify(names) === JSON.stringify(["rival", "second"]), `competitors ${JSON.stringify(got)}`);
      must(got.find((x) => x.name.toLowerCase() === "rival").at.startsWith("2026-12-05"), `Rival's last mention isn't the later call: ${JSON.stringify(got)}`);
      const refused = async (sql) => {
        await c.query("savepoint w");
        try { await c.query(sql); await c.query("release savepoint w"); return false; } catch { await c.query("rollback to savepoint w"); return true; }
      };
      const snap = (reasons, day) => `insert into deal_warning_snapshots (company_id, day, prospect_id, rep_id, level, reasons) values ('${C}','${day}','${P}','${REP}','at_risk','{${reasons}}')`;
      must(!(await refused(snap("competitor_mentioned,close_before_next_call", "2026-12-06"))), "a snapshot with the new warnings was refused");
      must(!(await refused(snap("no_todo", "2026-12-08"))), "0494: a snapshot with no_todo was refused");
      must(!(await refused(snap("unhandled_objection", "2026-12-09"))), "0496: a snapshot with unhandled_objection was refused");
      must(!(await refused(snap("champion_quiet", "2026-12-10"))), "0499: a snapshot with champion_quiet was refused");
      must(!(await refused(snap("no_reply_after_sent", "2026-12-11"))), "0504: a snapshot with no_reply_after_sent was refused");
      must(await refused(snap("made_up_warning", "2026-12-07")), "a snapshot with an unknown warning was accepted");
    })
  );

  // ── CLAIM — a company's own forecast categories (0462) ───────────────────────────────────────────
  //
  // Founder picker 2026-12-12. A manager sets the list, a rep can't; the list keeps the four bases' meaning; a deal's
  // category event may name an entry by id, in the id's shape only; the view shows the latest list, to the company only.
  results.push(
    await claim(c, "0462: managers set the forecast categories; bases keep their meaning; a deal names an entry by id", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, C2, MGR, REP, X, P] = ["c1", "c2", "a1", "a2", "a3", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0462 Co'),('${C2}','Claim 0462 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active','${MGR}'), ('${X}','${C2}','Member','admin','active',null)`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      const list = (cats, u = MGR, co = C) => `insert into deal_category_lists (company_id, categories, actor_id) values ('${co}', '${JSON.stringify(cats)}', '${u}')`;
      const good = [{ id: "commit", name: "Commit", maps_to: "commit" }, { id: "must_win", name: "Must win", maps_to: "commit" }, { id: "most_likely", name: "Most likely", maps_to: "best_case" }];

      await as(REP);
      must(await refused(list(good, REP)), "a rep set the company's categories");
      await as(MGR);
      must(await refused(list([{ id: "commit", name: "Commit", maps_to: "best_case" }])), "a base id was remapped to another base");
      must(await refused(list([{ id: "a", name: "Same", maps_to: "commit" }, { id: "b", name: "same ", maps_to: "pipeline" }])), "two entries with one name were accepted");
      must(await refused(list([{ id: "Bad Id", name: "X", maps_to: "commit" }])), "an id in the wrong shape was accepted");
      must(await refused(list([{ id: "a", name: "X", maps_to: "commit", note: "x" }])), "an extra key was accepted");
      must(await refused(list(good, MGR, C2)), "a manager set another company's categories");
      must(!(await refused(list(good))), "a manager couldn't set a valid list");
      const cur = (await c.query(`select categories from deal_category_list_current`)).rows;
      must(cur.length === 1 && cur[0].categories.length === 3, `the view shows ${JSON.stringify(cur)}`);
      await as(X);
      must((await c.query(`select 1 from deal_category_list_current`)).rowCount === 0, "another company reads this company's categories");

      // A deal's category event: a label in the id shape is kept; anything else is refused.
      await as(REP);
      const ev = (value) => `insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','forecast_category','${JSON.stringify(value)}','${REP}')`;
      must(!(await refused(ev({ category: "commit", reason: "other", label: "must_win" }))), "a category with a label was refused");
      must(!(await refused(ev({ category: "pipeline", reason: "other" }))), "a category without a label was refused");
      must(await refused(ev({ category: "commit", reason: "other", label: "Must Win" })), "a label in the wrong shape was accepted");
      must(await refused(ev({ category: "commit", reason: "other", note: "free text" })), "free text on a category event was accepted");
      await c.query(`reset role`);
      // Append-only: the list can't be edited or removed.
      await c.query(`update deal_category_lists set categories = '[{"id":"x","name":"X","maps_to":"omitted"}]' where company_id = '${C}'`);
      await c.query(`delete from deal_category_lists where company_id = '${C}'`);
      must(Number((await c.query(`select count(*) n from deal_category_lists where company_id = '${C}' and categories @> '[{"id":"must_win"}]'`)).rows[0].n) === 1, "the list was edited or deleted");
    })
  );

  // ── CLAIM — a deal's region and product line (0463) ──────────────────────────────────────────────
  //
  // C-FCST-05: two more facts on the deal's append-only log, { text } of 1–60 characters and nothing else.
  results.push(
    await claim(c, "0463: a deal takes a region and a product line as short text only", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, REP, P] = ["c3", "a4", "b2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0463 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const ev = (kind, value) => `insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','${kind}','${JSON.stringify(value)}','${REP}')`;
      for (const kind of ["region", "product_line"]) {
        must(!(await refused(ev(kind, { text: "EMEA" }))), `${kind}: a short text was refused`);
        must(await refused(ev(kind, { text: "   " })), `${kind}: blank text was accepted`);
        must(await refused(ev(kind, { text: "x".repeat(61) })), `${kind}: 61 characters were accepted`);
        must(await refused(ev(kind, { text: "EMEA", note: "x" })), `${kind}: an extra key was accepted`);
        must(await refused(ev(kind, { text: 5 })), `${kind}: a number was accepted`);
      }
      must(await refused(ev("territory", { text: "EMEA" })), "an unknown kind was accepted");
    })
  );

  // C-ENG-06: a logged activity may name the contact it was with — only one of its own company.
  results.push(
    await claim(c, "0478: an activity names a contact of its own company, never another company's", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, C2, REP, REP2, P, K, K2] = ["c8", "c9", "a9", "b9", "b8", "d8", "d9"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0478 Co'), ('${C2}','Claim 0478 Other')`);
      await c.query(`insert into auth.users (id) values ('${REP}'), ('${REP2}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active'), ('${REP2}','${C2}','Member','staff','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`insert into contacts (id, company_id, created_by) values ('${K}','${C}','${REP}'), ('${K2}','${C2}','${REP2}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const act = (k) => `insert into deal_activities (company_id, prospect_id, kind, occurred_at, source, actor_id, contact_id) values ('${C}','${P}','email_received',now(),'HubSpot','${REP}',${k ? `'${k}'` : "null"})`;
      must(!(await refused(act(K))), "an activity naming its own company's contact was refused");
      must(!(await refused(act(null))), "an activity naming no one was refused");
      must(await refused(act(K2)), "an activity named another company's contact");
    })
  );

  // C-ENG-28: each deal's last nightly warning, one row per deal, through the snapshots' own visibility.
  results.push(
    await claim(c, "0480: deal_last_warning is each deal's newest record, seen only as the snapshots allow", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, CEO, MGR, REP, PEER, P1, P2] = ["cb", "b1", "b2", "b3", "b4", "e8", "e9"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0480 Co')`);
      await c.query(`insert into auth.users (id) values ('${CEO}'),('${MGR}'),('${REP}'),('${PEER}')`);
      await c.query(
        `insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
         ('${CEO}','${C}','CEO',null,'active',null), ('${MGR}','${C}','Member','admin','active','${CEO}'),
         ('${REP}','${C}','Member','staff','active','${MGR}'), ('${PEER}','${C}','Member','staff','active','${CEO}')`
      );
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P1}','${C}','${REP}','${REP}'), ('${P2}','${C}','${PEER}','${PEER}')`);
      await c.query(`insert into deal_warning_snapshots (company_id, day, prospect_id, rep_id, level, reasons) values
        ('${C}','2026-12-01','${P1}','${REP}','ok','{}'), ('${C}','2026-12-03','${P1}','${REP}','at_risk','{gone_quiet,no_next_call}'),
        ('${C}','2026-12-02','${P1}','${REP}','watch','{gone_quiet}'), ('${C}','2026-12-02','${P2}','${PEER}','ok','{}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      // As Supabase grants by default (the deal-drivers route already reads the snapshots as the caller).
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      await as(REP);
      const mine = (await c.query(`select prospect_id, level, day::text from deal_last_warning where company_id='${C}'`)).rows;
      must(mine.length === 1 && mine[0].prospect_id === P1 && mine[0].level === "at_risk" && mine[0].day === "2026-12-03", `the rep's view is not one newest row of their own deal: ${JSON.stringify(mine)}`);
      await as(MGR);
      const mgr = (await c.query(`select prospect_id from deal_last_warning where company_id='${C}'`)).rows.map((r) => r.prospect_id);
      must(mgr.length === 1 && mgr[0] === P1, `the manager should see their rep's deal and not the peer's: ${JSON.stringify(mgr)}`);
      await as(PEER);
      const peer = (await c.query(`select prospect_id from deal_last_warning where company_id='${C}'`)).rows.map((r) => r.prospect_id);
      must(peer.length === 1 && peer[0] === P2, `a peer saw another rep's record through the view: ${JSON.stringify(peer)}`);
      await c.query(`reset role`);
    })
  );

  // C-ENG-52: a rep's booking link — set only as themselves, read by the company, https only, never edited.
  results.push(
    await claim(c, "0489: booking links are your own, company-readable, https only, append-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-000000000b${n}`;
      const [C, C2, REP, PEER, X] = ["c1", "c2", "a1", "a2", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0489 Co'),('${C2}','Claim 0489 Other')`);
      await c.query(`insert into auth.users (id) values ('${REP}'),('${PEER}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active'),('${PEER}','${C}','Member','staff','active'),('${X}','${C2}','CEO',null,'active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const link = (url, u = REP, co = C) => `insert into engage_booking_links (company_id, user_id, url) values ('${co}','${u}',${url === null ? "null" : `'${url}'`})`;

      await as(REP);
      must(!(await refused(link("https://cal.example.com/rae"))), "a rep couldn't set their own link");
      must(!(await refused(link(null))), "a rep couldn't clear their link");
      must(await refused(link("http://cal.example.com/rae")), "an http link was accepted");
      must(await refused(link("https://cal example.com")), "a link with a space was accepted");
      must(await refused(link("https://cal.example.com/x", PEER)), "a rep set a teammate's link");
      await c.query(`update engage_booking_links set url = 'https://evil.example.com' where user_id = '${REP}'`);
      await c.query(`delete from engage_booking_links where user_id = '${REP}'`);
      await as(PEER);
      must((await c.query(`select 1 from engage_booking_links where user_id = '${REP}'`)).rowCount === 2, "a teammate couldn't read the rep's link");
      await as(X);
      must(await refused(link("https://x.example.com", X, C)), "another company wrote into the company");
      must((await c.query(`select 1 from engage_booking_links`)).rowCount === 0, "another company read the links");
      await c.query(`reset role`);
      const urls = (await c.query(`select url from engage_booking_links where user_id = '${REP}' order by id`)).rows.map((r) => r.url);
      must(JSON.stringify(urls) === '["https://cal.example.com/rae",null]', `a link was edited or deleted: ${JSON.stringify(urls)}`);
    })
  );

  // ── CLAIM — the AI coach's verdict events are server-written only (0522) ─────────────────────────────────────────
  results.push(
    await claim(c, "0522-0527: a member cannot insert a server-only event kind, write about a call they cannot open, or file a decision in a topic they are not in; other kinds, their own calls, their own task steps and the server still can", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000522${n}`;
      const [A, U] = ["a1", "e1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${A}','Claim 0522 A')`);
      await c.query(`insert into auth.users (id, email) values ('${U}','u@c522.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${A}','Member','active')`);
      // 0524: one call of the member's own, one call and one score in another company (not readable to them).
      const [B, OWN, FOREIGN, FP, OTHER] = ["b1", "51", "52", "53", "e2"].map(id);
      await c.query(`insert into companies (id, name) values ('${B}','Claim 0524 B')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${OWN}','${A}','${U}','phone','2026-12-01T10:00:00Z'),('${FOREIGN}','${B}','${OTHER}','phone','2026-12-01T10:00:00Z')`);
      await c.query(`insert into pitch_scores (id, company_id, rep_id, session_id, recorded_at, rubric_version, qualifying, not_qualifying_reason) values ('${FP}','${B}','${OTHER}','${FOREIGN}', now(), 'attfiber-v1', true, null)`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`grant insert on events to authenticated`);
      const as = async (sql) => {
        await c.query("savepoint v");
        await c.query(`set local role authenticated`);
        await c.query(`set local "request.jwt.claim.sub" = '${U}'`);
        let err = null;
        try { await c.query(sql); } catch (e) { err = String(e?.message ?? e); }
        if (err) await c.query("rollback to savepoint v");
        await c.query(`reset role`);
        if (!err) await c.query("release savepoint v");
        return err;
      };
      const ins = (kind) => `insert into events (company_id, actor, kind, subject, payload) values ('${A}','${U}','${kind}','chat_topic:c522','{"grade":"productive"}')`;
      const e1 = await as(ins("coach.message_graded"));
      must(e1 && /written by the server only/.test(e1), `a member inserted a grade verdict (err=${e1})`);
      const e2 = await as(ins("coach.analyze_returned"));
      must(e2 && /written by the server only/.test(e2), `a member inserted an analyze verdict (err=${e2})`);
      // 0523: every server-only kind is refused the same way.
      for (const k of ["coach.session_summary_generated", "coach.dissect_generated", "coach.pitch_score_answered", "coach.practice_scored", "task.overran_due_date", "care.conversation.assigned"]) {
        const e = await as(ins(k));
        must(e && /written by the server only/.test(e), `a member inserted ${k} (err=${e})`);
      }
      const ok = await as(ins("coach.session_decision"));
      must(!ok, `a member could not insert an ordinary event (err=${ok})`);
      // 0526: the review verdict and the task step / participant notices are server-only too ...
      for (const k of ["coach.sales_review_generated", "task.step_completed", "task.step_reopened", "task.participant_added"]) {
        const e = await as(ins(k));
        must(e && /written by the server only/.test(e), `a member inserted ${k} (err=${e})`);
      }
      // 0527: Decision Dialogue events need a topic the member actively participates in.
      const [TIN, TOUT] = [id("81"), id("82")];
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into chat_topics (id, company_id, title) values ('${TIN}','${A}','Claim 0527 in'),('${TOUT}','${A}','Claim 0527 out')`);
      await c.query(`insert into chat_participants (topic_id, user_id, role) values ('${TIN}','${U}','admin')`);
      await c.query(`set local session_replication_role = origin`);
      const dec = (topic) => `insert into events (company_id, actor, kind, subject, payload) values ('${A}','${U}','decision.opened','chat_topic:${topic}','{}')`;
      const inTopic = await as(dec(TIN));
      must(!inTopic, `a participant could not open a decision in their topic (err=${inTopic})`);
      const outTopic = await as(dec(TOUT));
      must(outTopic && /topic you are in/.test(outTopic), `a non-participant filed a decision event (err=${outTopic})`);
      // ... yet a member completing a step on their own task still records task.step_completed, through the trigger.
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into tasks (id, company_id, title, status, assignee_user_id, assignee) values ('${id("71")}','${A}','Claim 0526 task','To Do','${U}','U')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant insert, update on task_steps to authenticated`);
      const step = await as(`insert into task_steps (task_id, step_order, body, completed_at) values ('${id("71")}', 1, 'Call the client', now())`);
      must(!step, `a member could not complete a step on their own task (err=${step})`);
      const stepEv = (await c.query(`select count(*)::int n from events where company_id = '${A}' and kind = 'task.step_completed' and subject = 'task:${id("71")}'`)).rows[0].n;
      must(stepEv === 1, `expected the trigger to record one step event, got ${stepEv}`);
      // 0524: consent and mentions are server-only; a call subject must name a call or score the member can open.
      for (const k of ["coach.recording_consent_confirmed", "mention.created"]) {
        const e = await as(ins(k));
        must(e && /written by the server only/.test(e), `a member inserted ${k} (err=${e})`);
      }
      const onCall = (subject) => `insert into events (company_id, actor, kind, subject, payload) values ('${A}','${U}','coach.session_decision','${subject}','{}')`;
      const own = await as(onCall(`sales_session:${OWN}`));
      must(!own, `a member could not write about their own call (err=${own})`);
      for (const subj of [`sales_session:${FOREIGN}`, `pitch:${FP}`, "sales_session:adhoc", `pitch:not-a-uuid`]) {
        const e = await as(onCall(subj));
        must(e && /a call you can open/.test(e), `a member wrote about ${subj} (err=${e})`);
      }
      await c.query(onCall(`sales_session:${FOREIGN}`)); // the server is not held to the member's reach
      await c.query(ins("coach.message_graded")); // the server (the harness's own role) still writes it
      const n = (await c.query(`select count(*)::int n from events where company_id = '${A}' and kind = 'coach.message_graded'`)).rows[0].n;
      must(n === 1, `expected exactly the server's one grade event, got ${n}`);
    })
  );

  // ── CLAIM — approval limits are set by a controller and bind the approver (0116/0157) ──────────────────────────
  results.push(
    await claim(c, "Finance roles (0157): only a controller grants roles or sets limits; an approver can't lift their own ceiling or approve a bill above it until a controller raises it", async () => {
      const id = (n) => `fa000000-0000-4000-8000-00000000b0${n}`;
      const [C, CTRL, APPR, MAKER, MEMBER, P, VEN, BILL, A2000, A6000] = ["c1", "e1", "e2", "e3", "e4", "f1", "d1", "b1", "a1", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim roles')`);
      await c.query(`insert into auth.users (id) values ('${CTRL}'),('${APPR}'),('${MAKER}'),('${MEMBER}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${CTRL}','${C}','Member','active'),('${APPR}','${C}','Member','active'),
        ('${MAKER}','${C}','Member','active'),('${MEMBER}','${C}','Member','active')`);
      await c.query(`insert into fin_roles (company_id, user_id, role, approval_limit) values ('${C}','${CTRL}','controller',null),
        ('${C}','${APPR}','approver',50),('${C}','${MAKER}','accountant',null)`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','2026','2026-01-01','2026-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A2000}','${C}','2000','Accounts Payable','liability','credit'),('${A6000}','${C}','6000','Software','expense','debit')`);
      await c.query(`insert into fin_vendors (id, company_id, name) values ('${VEN}','${C}','Vendor')`);
      await c.query(`insert into fin_bills (id, company_id, vendor_id, bill_number, bill_date, currency, created_by) values ('${BILL}','${C}','${VEN}','B-1','2026-06-01','USD','${MAKER}')`);
      await c.query(`insert into fin_bill_lines (company_id, bill_id, line_no, account_id, amount) values ('${C}','${BILL}',1,'${A6000}',100)`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant select, insert, update, delete on fin_roles to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
      const run = async (sql) => {
        await c.query("savepoint fr");
        try { const r = await c.query(sql); await c.query("release savepoint fr"); return { n: r.rowCount, e: null }; } catch (e) { await c.query("rollback to savepoint fr"); return { n: 0, e: String(e?.message ?? e) }; }
      };
      const setLimit = (who, v) => `update fin_roles set approval_limit = ${v} where company_id = '${C}' and user_id = '${who}'`;

      await as(APPR);
      must((await run(setLimit(APPR, "null"))).n === 0, "an approver lifted their own ceiling");
      must((await run(setLimit(APPR, 1000))).n === 0, "an approver raised their own ceiling");
      const over = await run(`select fin_approve_bill('${BILL}')`);
      must(/Approval limit exceeded/.test(over.e ?? ""), `an approver approved a bill above their limit: ${over.e}`);
      await as(MEMBER);
      must((await run(`insert into fin_roles (company_id, user_id, role) values ('${C}','${MEMBER}','cfo')`)).e !== null, "a member granted themselves a finance role");
      await as(MAKER);
      must((await run(setLimit(APPR, 1000))).n === 0, "an accountant set an approval limit");
      await as(CTRL);
      must((await run(setLimit(APPR, 200))).n === 1, "a controller couldn't set an approver's limit");
      await as(APPR);
      const ok = await run(`select fin_approve_bill('${BILL}')`);
      must(ok.e === null, `an approver couldn't approve a bill within their raised limit: ${ok.e}`);
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — a bill is approved by someone else and never over-paid (0123/0127/0130/0147) ───────────────────────
  results.push(
    await claim(c, "AP (0542): a bill's creator can't approve it and a member can't approve or pay; a part payment keeps it approved, the last one marks it paid, an over-payment and another company's bill are refused", async () => {
      const id = (n) => `fa000000-0000-4000-8000-00000000a0${n.replace('u','e').replace('p','f').replace('v','d')}`;
      const [C, C2, MAKER, CHECKER, MEMBER, OTHER, P, VEN, BILL, XVEN, XBILL, A2000, A1000, A6000] =
        ["c1", "c2", "u1", "u2", "u3", "u4", "p1", "v1", "b1", "v2", "b2", "a1", "a2", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim AP'),('${C2}','Claim AP Other')`);
      await c.query(`insert into auth.users (id) values ('${MAKER}'),('${CHECKER}'),('${MEMBER}'),('${OTHER}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${MAKER}','${C}','CEO','active'),('${CHECKER}','${C}','CEO','active'),
        ('${MEMBER}','${C}','Member','active'),('${OTHER}','${C2}','CEO','active')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD'),('${C2}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','2026','2026-01-01','2026-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A2000}','${C}','2000','Accounts Payable','liability','credit'),('${A1000}','${C}','1000','Cash','asset','debit'),
        ('${A6000}','${C}','6000','Software','expense','debit')`);
      await c.query(`insert into fin_vendors (id, company_id, name) values ('${VEN}','${C}','Vendor'),('${XVEN}','${C2}','Vendor')`);
      await c.query(`insert into fin_bills (id, company_id, vendor_id, bill_number, bill_date, currency, created_by) values
        ('${BILL}','${C}','${VEN}','B-1','2026-06-01','USD','${MAKER}'),('${XBILL}','${C2}','${XVEN}','B-1','2026-06-01','USD','${OTHER}')`);
      await c.query(`insert into fin_bill_lines (company_id, bill_id, line_no, account_id, amount) values ('${C}','${BILL}',1,'${A6000}',100)`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
      const err = async (sql) => {
        await c.query("savepoint ap");
        try { await c.query(sql); await c.query("release savepoint ap"); return null; } catch (e) { await c.query("rollback to savepoint ap"); return String(e?.message ?? e); }
      };
      const approve = (b) => `select fin_approve_bill('${b}')`;
      const pay = (b, amt) => `select fin_pay_bill('${b}', ${amt}, '2026-06-10')`;
      const status = async () => { await c.query(`reset role`); const s = (await c.query(`select status from fin_bills where id = '${BILL}'`)).rows[0].status; await c.query(`set local role authenticated`); return s; };

      await as(MEMBER);
      // 0542: with no finance role every capability answers false, never NULL (a NULL slipped past `if not ...`).
      const caps = (await c.query(`select fin_can_enter() e, fin_can_approve() a, fin_can_manage_periods() m, fin_can_configure() f`)).rows[0];
      must(caps.e === false && caps.a === false && caps.m === false && caps.f === false, `a member's finance capabilities should be false: ${JSON.stringify(caps)}`);
      // 0543: a member can't hand out approval authority they don't hold (fin_delegate_approval's own guard).
      { const d = await err(`select fin_delegate_approval('${CHECKER}', '2026-06-01', '2026-06-30')`); must(/cannot delegate approval authority/.test(d ?? ""), `a member delegated approval authority: ${d}`); }
      { const m = await err(approve(BILL)); must(/Not authorized/.test(m ?? ""), `a member approved a bill: ${m}`); }
      await as(MAKER);
      must(/Segregation of duties/.test((await err(approve(BILL))) ?? ""), "the bill's creator approved it");
      await as(CHECKER);
      must(/Bill not found/.test((await err(approve(XBILL))) ?? ""), "another company's bill was approved");
      must((await err(pay(BILL, 10))) !== null, "a draft bill was paid");
      const e1 = await err(approve(BILL));
      must(e1 === null, `a second approver couldn't approve the bill: ${e1}`);
      must((await status()) === "approved", "the approved bill isn't approved");
      must(/Only a draft/.test((await err(approve(BILL))) ?? ""), "an approved bill was approved again");
      await as(MEMBER);
      must(/Not authorized/.test((await err(pay(BILL, 10))) ?? ""), "a member paid a bill");
      await as(CHECKER);
      must((await err(pay(BILL, 0))) !== null, "a zero payment was taken");
      const p1 = await err(pay(BILL, 60));
      must(p1 === null, `a part payment failed: ${p1}`);
      must((await status()) === "approved", "a part-paid bill left approved");
      must(/exceeds the outstanding balance/.test((await err(pay(BILL, 41))) ?? ""), "an over-payment was taken");
      const p2 = await err(pay(BILL, 40));
      must(p2 === null, `the last payment failed: ${p2}`);
      must((await status()) === "paid", "a fully paid bill isn't marked paid");
      must((await err(pay(BILL, 1))) !== null, "a paid bill took another payment");
      await c.query(`reset role`);
      const paid = Number((await c.query(`select coalesce(sum(amount),0) n from fin_payments where bill_id = '${BILL}'`)).rows[0].n);
      must(paid === 100, `payments should total the bill (100), got ${paid}`);
    })
  );

  // ── CLAIM — depreciation covers the whole period it is posted into (0531) ─────────────────────────────────────
  results.push(
    await claim(c, "0531: an asset bought mid-year depreciates for the months it was held in a year-long period, dated inside the period", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000531${n}`;
      const [C, U, P, ASSET, A1500, A6500, A1900] = ["c1", "e1", "11", "21", "31", "32", "33"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0531')`);
      await c.query(`insert into auth.users (id, email) values ('${U}','u@c531.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','2026','2026-01-01','2026-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A1500}','${C}','1500','Equipment','asset','debit'),('${A6500}','${C}','6500','Depreciation Expense','expense','debit'),
        ('${A1900}','${C}','1900','Accumulated Depreciation','asset','debit')`);
      await c.query(`insert into fin_fixed_assets (id, company_id, name, asset_account_id, acquired_date, cost, salvage_value, useful_life_months, created_by)
        values ('${ASSET}','${C}','Laptop','${A1500}','2026-03-15',1200,0,12,'${U}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`set local role authenticated`);
      await c.query(`set local "request.jwt.claim.sub" = '${U}'`);
      const entry = (await c.query(`select fin_run_depreciation('${ASSET}','${P}') e`)).rows[0].e;
      await c.query(`reset role`);
      const dep = (await c.query(`select amount::numeric a from fin_depreciation_entries where asset_id = '${ASSET}'`)).rows[0].a;
      must(Number(dep) === 1000, `expected 10 months x 100 = 1000 (March to December), got ${dep}`);
      const date = (await c.query(`select entry_date::text d from fin_journal_entries where id = '${entry}'`)).rows[0].d;
      must(date === "2026-03-15", `the entry should be dated at acquisition inside the period, got ${date}`);
    })
  );

  // ── CLAIM — finance entries sit in their period; period status moves only through the RPCs (0530) ─────────────
  results.push(
    await claim(c, "0530: an entry dated outside its period or in another company's period is refused; a member can't flip a period's status; a lock stamps closed_at; a line can't use another company's account", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000530${n}`;
      const [C, D, U, NOV, DEC, FOREIGN, ACC, XACC, E1] = ["c1", "c2", "e1", "11", "12", "13", "21", "22", "31"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0530'),('${D}','Claim 0530 other')`);
      await c.query(`insert into auth.users (id, email) values ('${U}','u@c530.test')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values
        ('${NOV}','${C}','Nov','2026-11-01','2026-11-30','closed'),('${DEC}','${C}','Dec','2026-12-01','2026-12-31','open'),
        ('${FOREIGN}','${D}','Dec D','2026-12-01','2026-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${ACC}','${C}','5000','Expense','expense','debit'),('${XACC}','${D}','5000','Expense D','expense','debit')`);
      await c.query(`set local session_replication_role = origin`);
      const err = async (sql) => {
        await c.query("savepoint e");
        try { await c.query(sql); await c.query("release savepoint e"); return null; } catch (e) { await c.query("rollback to savepoint e"); return String(e?.message ?? e); }
      };
      const entry = (eid, date, period) => `insert into fin_journal_entries (id, company_id, entry_date, period_id, description, created_by) values ('${eid}','${C}','${date}','${period}','c530','${U}')`;
      const dated = await err(entry(id("41"), "2026-11-28", DEC));
      must(dated && /outside its period/.test(dated), `an entry dated in closed November posted with December's id was accepted (err=${dated})`);
      const foreign = await err(entry(id("42"), "2026-12-05", FOREIGN));
      must(foreign && /not one of this company/.test(foreign), `an entry in another company's period was accepted (err=${foreign})`);
      const ok = await err(entry(E1, "2026-12-05", DEC));
      must(!ok, `an entry dated inside its own open period was refused (err=${ok})`);
      const line = (acc) => `insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit) values ('${C}','${E1}',1,'${acc}',10)`;
      const xline = await err(line(XACC));
      must(xline && /not one of this company/.test(xline), `a line on another company's account was accepted (err=${xline})`);
      const okLine = await err(line(ACC));
      must(!okLine, `a line on the company's own account was refused (err=${okLine})`);
      // A member's direct status change is refused (RLS is lifted inside this rolled-back claim so the trigger is what answers).
      await c.query(`alter table fin_periods disable row level security`);
      await c.query(`grant select, update on fin_periods to authenticated`);
      await c.query("savepoint m");
      await c.query(`set local role authenticated`);
      await c.query(`set local "request.jwt.claim.sub" = '${U}'`);
      let flip = null;
      try { await c.query(`update fin_periods set status = 'open' where id = '${NOV}'`); } catch (e) { flip = String(e?.message ?? e); }
      await c.query("rollback to savepoint m");
      await c.query(`reset role`);
      must(flip && /close \/ reopen \/ lock/.test(flip), `a member reopened a closed period directly (err=${flip})`);
      // The owner (as the RPCs run) may lock; locking stamps closed_at when the period had none.
      await c.query(`update fin_periods set closed_at = null where id = '${NOV}'`);
      await c.query(`update fin_periods set status = 'locked' where id = '${NOV}'`);
      const stamped = (await c.query(`select closed_at is not null s from fin_periods where id = '${NOV}'`)).rows[0].s;
      must(stamped === true, "locking a period left closed_at empty, so the integrity check can't see later activity");
    })
  );

  // ── CLAIM — the durability sweep moves past checks it has already raised (0529) ──────────────────────────────
  results.push(
    await claim(c, "0529: raising a durability notice works (it raised on every call before), stamps the check once, also when the event already existed", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000529${n}`;
      const [C, V1, V2, K1, K2] = ["c1", "71", "72", "81", "82"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0529')`);
      await c.query(`insert into support_conversations (id, company_id) values ('${V1}','${C}'),('${V2}','${C}')`);
      await c.query(`insert into support_durability_checks (id, conversation_id, company_id, scheduled_for) values ('${K1}','${V1}','${C}', now() - interval '1 day'),('${K2}','${V2}','${C}', now() - interval '1 day')`);
      // K2's notice went out before 0529, so it has an event but no stamp.
      await c.query(`insert into events (company_id, kind, subject, payload) values ('${C}','care.conversation.durability_due','support_conversation:${V2}', jsonb_build_object('check_id','${K2}'))`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`select emit_care_durability_due_event('${K1}')`);
      await c.query(`select emit_care_durability_due_event('${K1}')`);
      await c.query(`select emit_care_durability_due_event('${K2}')`);
      const ev = (await c.query(`select count(*)::int n from events where company_id = '${C}' and kind = 'care.conversation.durability_due'`)).rows[0].n;
      must(ev === 2, `expected one event per check (2), got ${ev}`);
      const unstamped = (await c.query(`select count(*)::int n from support_durability_checks where company_id = '${C}' and due_notified_at is null`)).rows[0].n;
      must(unstamped === 0, `expected both checks stamped, ${unstamped} left`);
      // The notice names who to tell: the conversation's assigned agent when no resolution recorded one.
      const who = (await c.query(`select payload->>'captured_by_agent_id' a from events where company_id = '${C}' and payload->>'check_id' = '${K1}'`)).rows[0].a;
      must(who === null, `a check with no resolution or assignee should name nobody, got ${who}`);
    })
  );

  // ── CLAIM — an agent stops when its owner is removed, on their own deals too (0528) ───────────────────────────
  results.push(
    await claim(c, "0528: rss_agent_can_see is true for an active owner on their own deal and false once they are removed", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000528${n}`;
      const [C, ACT, GONE] = ["c1", "e1", "e2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0528')`);
      await c.query(`insert into auth.users (id, email) values ('${ACT}','a@c528.test'),('${GONE}','g@c528.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ACT}','${C}','Member','active'),('${GONE}','${C}','Member','removed')`);
      await c.query(`set local session_replication_role = origin`);
      const see = async (o, r) => (await c.query(`select rss_agent_can_see('${o}','${r}') v`)).rows[0].v;
      must((await see(ACT, ACT)) === true, "an active owner's agent can't act on their own deal");
      must((await see(GONE, GONE)) === false, "a removed owner's agent still acts on their own deal (0528)");
      must((await see(ACT, GONE)) === false, "a non-admin member's agent can act on a teammate's deal");
    })
  );

  // ── CLAIM — the Understanding Gate's evidence is derived, never hand-made (0525) ──────────────────────────────
  // A member's signal comes only from derive_signals_for_event over an event written in the same transaction; a
  // direct insert, a re-derivation of an older event, and a link to another company's signal are refused.
  results.push(
    await claim(c, "0525: a member cannot hand-make a signal, re-derive an old event, or link a foreign signal; same-step derivation and the server still work", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000525${n}`;
      const [A, B, U, OLD, FS, PR] = ["a1", "b1", "e1", "51", "52", "53"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${A}','Claim 0525 A'),('${B}','Claim 0525 B')`);
      await c.query(`insert into auth.users (id, email) values ('${U}','u@c525.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${A}','Member','active')`);
      await c.query(`insert into signal_sources (event_kind, signal_kind, source_template, notes) values ('harness.c525','c525_signal','x:\${payload.k}','harness')`);
      await c.query(`insert into events (id, company_id, actor, kind, subject, payload, created_at) values ('${OLD}','${A}','${U}','harness.c525','x:old','{"k":"old"}', now() - interval '1 minute')`);
      await c.query(`insert into signals (id, company_id, kind, source) values ('${FS}','${B}','c525_signal','x:foreign')`);
      await c.query(`insert into problems (id, company_id, kind, title) values ('${PR}','${A}','c525','Claim 0525 problem')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`grant insert on events, signals, problem_signals to authenticated`);
      const as = async (sql) => {
        await c.query("savepoint v");
        await c.query(`set local role authenticated`);
        await c.query(`set local "request.jwt.claim.sub" = '${U}'`);
        let err = null;
        try { await c.query(sql); } catch (e) { err = String(e?.message ?? e); }
        if (err) await c.query("rollback to savepoint v");
        await c.query(`reset role`);
        if (!err) await c.query("release savepoint v");
        return err;
      };
      const direct = await as(`insert into signals (company_id, kind, source) values ('${A}','c525_signal','x:forged')`);
      must(direct && /derived from events/.test(direct), `a member hand-made a signal (err=${direct})`);
      const stale = await as(`select * from derive_signals_for_event('${OLD}')`);
      must(stale && /same step/.test(stale), `a member re-derived an older event (err=${stale})`);
      const same = await as(`with e as (insert into events (company_id, actor, kind, subject, payload) values ('${A}','${U}','harness.c525','x:new','{"k":"new"}') returning id) select derive_signals_for_event(id) from e`);
      must(!same, `a member could not derive from an event written in the same step (err=${same})`);
      const made = (await c.query(`select count(*)::int n from signals where company_id = '${A}' and source = 'x:new'`)).rows[0].n;
      must(made === 1, `expected one derived signal, got ${made}`);
      const link = await as(`insert into problem_signals (problem_id, signal_id) values ('${PR}','${FS}')`);
      must(link && /row-level security/.test(link), `a member linked another company's signal (err=${link})`);
      const own = (await c.query(`select id from signals where company_id = '${A}' and source = 'x:new'`)).rows[0].id;
      const okLink = await as(`insert into problem_signals (problem_id, signal_id) values ('${PR}','${own}')`);
      must(!okLink, `a member could not link their own company's signal (err=${okLink})`);
      await c.query(`insert into signals (company_id, kind, source) values ('${A}','c525_signal','x:server')`); // the server still writes
      const srv = await c.query(`select count(*)::int n from derive_signals_for_event('${OLD}')`);
      must(srv.rows[0].n === 1, `the server could not derive an older event (got ${srv.rows[0].n})`);
    })
  );

  // ── CLAIM — a C.A.R.E tenant's plan, quota and trial are server-managed (0521) ─────────────────────────────────
  // A company admin may still edit their widget, but not the billing facts in the same row, and may not delete and
  // re-insert the row to restart the extension trial. The service role still writes them.
  results.push(
    await claim(c, "0521: a company admin can edit the widget but not the plan, quota or trial, and cannot reset the row", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000521${n}`;
      const [A, ADM] = ["a1", "e1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${A}','Claim 0521 A')`);
      await c.query(`insert into auth.users (id, email) values ('${ADM}','adm@c521.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ADM}','${A}','CEO','active')`);
      await c.query(`delete from care_tenant_config where company_id = '${A}'`);
      await c.query(`insert into care_tenant_config (company_id, plan) values ('${A}','pilot')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`grant select, insert, update, delete on care_tenant_config to authenticated`);
      const as = async (sql) => {
        await c.query("savepoint t");
        await c.query(`set local role authenticated`);
        await c.query(`set local "request.jwt.claim.sub" = '${ADM}'`);
        let err = null;
        try { await c.query(sql); } catch (e) { err = String(e?.message ?? e); }
        if (err) await c.query("rollback to savepoint t");
        await c.query(`reset role`);
        if (!err) await c.query("release savepoint t");
        return err;
      };
      const row = async () => (await c.query(`select plan, monthly_conversation_quota q, extension_trial_started_at t, widget_color w from care_tenant_config where company_id = '${A}'`)).rows[0];
      const ok = await as(`update care_tenant_config set widget_color = '#123456' where company_id = '${A}'`);
      must(!ok && (await row()).w === "#123456", `the admin could not edit their widget (err=${ok})`);
      const e1 = await as(`update care_tenant_config set plan = 'enterprise' where company_id = '${A}'`);
      must(e1 && /plan is server-managed/.test(e1), `the admin set their own plan (err=${e1})`);
      const e2 = await as(`update care_tenant_config set monthly_conversation_quota = 100000 where company_id = '${A}'`);
      must(e2 && /quota is server-managed/.test(e2), `the admin raised their quota (err=${e2})`);
      const e3 = await as(`update care_tenant_config set extension_trial_started_at = now() where company_id = '${A}'`);
      must(e3 && /trial_started_at is server-managed/.test(e3), `the admin restarted their trial (err=${e3})`);
      const e4 = await as(`delete from care_tenant_config where company_id = '${A}'`);
      must(e4 && /delete is not allowed/.test(e4), `the admin deleted their row (err=${e4})`);
      const r = await row();
      must(r && r.plan === "pilot" && r.t === null, "billing facts changed");
      // The service role (the harness's own role) still writes them, as extensionEntitlement and the settings route do.
      await c.query(`update care_tenant_config set extension_trial_started_at = now(), plan = 'pro' where company_id = '${A}'`);
      must((await row()).plan === "pro", "the server could not set the plan");
    })
  );

  // ── CLAIM — a call's recording pointer is server-set only; members can't write into the assets bucket (0520) ───
  results.push(
    await claim(c, "0520: a rep can't set or change their call's audio pointer; no policy lets a member write the assets bucket", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000520${n}`;
      const [C, U, S1] = ["c1", "a1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0520 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, audio_asset_url) values ('${S1}','${C}','${U}','phone','assets-v1/${C}/2026/12/mine.webm')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select, insert, update on all tables in schema public to authenticated`);
      const as = async (sql) => {
        await c.query("savepoint p");
        await c.query(`set local role authenticated`);
        await c.query(`set local "request.jwt.claim.sub" = '${U}'`);
        let err = null;
        try { await c.query(sql); } catch (e) { err = String(e?.message ?? e); }
        if (err) await c.query("rollback to savepoint p");
        await c.query(`reset role`);
        if (!err) await c.query("release savepoint p");
        return err;
      };
      const e1 = await as(`update coaching_sessions set audio_asset_url = 'assets-v1/${C}/colleague/recording.webm' where id = '${S1}'`);
      must(e1 && /audio_asset_url is set by the server/.test(e1), `a rep repointed their call's audio (err=${e1})`);
      const e2 = await as(`update coaching_sessions set audio_asset_url = null where id = '${S1}'`);
      must(e2 && /audio_asset_url/.test(e2), `a rep cleared their call's audio pointer directly (err=${e2})`);
      must((await c.query(`select audio_asset_url u from coaching_sessions where id = '${S1}'`)).rows[0].u === `assets-v1/${C}/2026/12/mine.webm`, "the pointer changed");
      // The server (service role / owner) still sets it.
      await c.query(`update coaching_sessions set audio_asset_url = 'assets-v1/${C}/2026/12/new.webm' where id = '${S1}'`);
      must((await c.query(`select audio_asset_url u from coaching_sessions where id = '${S1}'`)).rows[0].u.endsWith("new.webm"), "the server could not set the pointer");
      const w = await c.query(`select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('INSERT', 'UPDATE', 'ALL') and 'authenticated' = any(roles) and (coalesce(qual, '') || coalesce(with_check, '')) like '%assets-v1%'`);
      must(w.rowCount === 0, `a member can write the assets bucket: ${w.rows.map((x) => x.policyname).join(", ")}`);
    })
  );

  // A member never reads the assets bucket directly: recordings there are served only through routes that check
  // access and trims (0493). Any policy letting authenticated users SELECT assets-v1 is a way around them.
  results.push(
    await claim(c, "0493: no policy lets a signed-in member read the assets bucket directly", async () => {
      const r = await c.query(`select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('SELECT', 'ALL') and 'authenticated' = any(roles) and coalesce(qual, '') like '%assets-v1%'`);
      must(r.rowCount === 0, `a member can read the assets bucket: ${r.rows.map((x) => x.policyname).join(", ")}`);
    })
  );

  // C-ENG-02: a flow step can be a manual LinkedIn message; copying a manager stays email-only.
  results.push(
    await claim(c, "0492: a flow takes a LinkedIn step; unknown kinds and a copied manager off email are refused", async () => {
      const ok = async (steps) => (await c.query(`select public.rss_valid_flow_steps($1::jsonb) as v`, [JSON.stringify(steps)])).rows[0].v;
      const step = (kind, extra = {}) => ({ kind, title: "Connect", body: "Hi", delay: { amount: 1, unit: "business_days" }, ...extra });
      must((await ok([step("email"), step("linkedin"), step("call"), step("task")])) === true, "a flow with a LinkedIn step was refused");
      must((await ok([step("fax")])) === false, "an unknown step kind was accepted");
      must((await ok([step("linkedin", { copy: "cc_manager" })])) === false, "a LinkedIn step copying the manager was accepted");
      must((await ok([step("email", { copy: "bcc_manager" })])) === true, "an email step copying the manager was refused");
    })
  );

  // C-AI-25: an on-demand agent's reference document — both parts or neither, bounded, fixed with the agent.
  results.push(
    await claim(c, "0491: an on-demand agent's document is whole, bounded, and never changes after it is made", async () => {
      const id = (n) => `fe000000-0000-4000-8000-000000000c${n}`;
      const [C, M] = ["c1", "a1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0491 Co')`);
      await c.query(`insert into auth.users (id) values ('${M}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${M}','${C}','Member','admin','active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const doc = "Seats are sold in packs of ten. The floor price is list minus 15 percent.";
      const add = (name, text) => `insert into on_demand_agents (company_id, created_by, name, instruction, reference_name, reference_text) values ('${C}','${M}','Price check','Check each price the rep quoted against the sheet.',${name === null ? "null" : `'${name}'`},${text === null ? "null" : `'${text}'`}) returning id`;
      must(!(await refused(add(null, null))), "an agent without a document was refused");
      must(!(await refused(add("Price sheet", doc))), "an agent with a document was refused");
      must(await refused(add("Price sheet", null)), "a document name without its text was accepted");
      must(await refused(add(null, doc)), "a document's text without a name was accepted");
      must(await refused(add("Price sheet", "too short")), "a near-empty document was accepted");
      must(await refused(add("Price sheet", "x".repeat(20001))), "a document over 20,000 characters was accepted");
      const aid = (await c.query(`select id from on_demand_agents where company_id = '${C}' and reference_name is not null`)).rows[0].id;
      must(await refused(`update on_demand_agents set reference_text = 'Seats are free for everyone, always and forever.' where id = '${aid}'`), "a document was edited after the agent was made");
      must(!(await refused(`update on_demand_agents set retired_at = now() where id = '${aid}'`)), "an agent with a document couldn't be retired");
    })
  );

  // C-CI-81: a feature request from a call's transcript line — filed by who can open the call, as themselves, never
  // edited; erasure's delete of the call's lines blanks its requests (§3.1.1), and a plain delete blanks nothing.
  results.push(
    await claim(c, "0488/0490: feature requests sit on a real line, follow the call, are append-only, and erasure blanks them", async () => {
      const id = (n) => `fe000000-0000-4000-8000-000000000a${n}`;
      const [C, C2, REP, X, S1, R1] = ["c1", "c2", "a1", "a2", "b1", "e1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0488 Co'),('${C2}','Claim 0488 Other')`);
      await c.query(`insert into auth.users (id) values ('${REP}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active'),('${X}','${C2}','CEO',null,'active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${REP}','phone','2026-12-01T10:00:00Z')`);
      await c.query(`insert into coaching_transcript_segments (session_id, speaker, text, seq, spoken_at, version) values ('${S1}','customer','we need a Spanish menu',2,'2026-12-01T10:00:05Z',1)`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const file = (title, u = REP, co = C) => `insert into feature_requests (company_id, session_id, seq, at_ms, title, actor_id) values ('${co}','${S1}',2,5000,'${title}','${u}')`;

      await as(REP);
      must(!(await refused(file("Spanish menu"))), "the call's rep couldn't file a request");
      must(await refused(file("   ")), "a blank request was accepted");
      must(await refused(file("x".repeat(121))), "a request over 120 characters was accepted");
      must(await refused(file("as someone else", X)), "a request was filed as someone else");
      // 0490: only on a real line of the call, and never the literal "[erased]".
      must(await refused(`insert into feature_requests (company_id, session_id, seq, at_ms, title, actor_id) values ('${C}','${S1}',99,null,'On no line','${REP}')`), "a request on a line the call doesn't have was accepted");
      must(await refused(file(" [Erased] ")), "the literal [erased] title was accepted");
      must((await c.query(`select 1 from feature_requests where session_id = '${S1}'`)).rowCount === 1, "the rep couldn't read their request");
      await c.query(`update feature_requests set title = 'edited' where session_id = '${S1}'`);
      await c.query(`delete from feature_requests where session_id = '${S1}'`);
      await as(X);
      must(await refused(file("x", X, C2)), "another company filed on the call");
      must(await refused(file("x", X, C)), "another company filed into the call's company");
      must((await c.query(`select 1 from feature_requests`)).rowCount === 0, "another company read the requests");
      await c.query(`reset role`);
      const titles = async () => (await c.query(`select title from feature_requests where session_id = '${S1}'`)).rows.map((r) => r.title);
      must(JSON.stringify(await titles()) === '["Spanish menu"]', `a request was edited or deleted outside erasure: ${JSON.stringify(await titles())}`);

      // A plain delete of the call's lines (no erasure) blanks nothing; erasure's delete blanks the request.
      await c.query("savepoint plain");
      await c.query(`delete from coaching_transcript_segments where session_id = '${S1}'`);
      must(JSON.stringify(await titles()) === '["Spanish menu"]', "a plain line delete blanked the request");
      await c.query("rollback to savepoint plain");
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${REP}','client_label','${"a".repeat(64)}','B…s')`);
      await c.query(`select rss_erase_sessions('${C}','${R1}', array['${S1}']::uuid[], '${REP}')`);
      must(JSON.stringify(await titles()) === '["[erased]"]', `erasure left the request: ${JSON.stringify(await titles())}`);
      must(Number((await c.query(`select count(*) n from feature_requests where session_id = '${S1}' and actor_id = '${REP}'`)).rows[0].n) === 1, "erasure removed the fact that a request was filed");
    })
  );

  // C-ENAB-41: a comment on a library item is said once — no edit, no delete — except by erasure, which deletes the
  // comments on the erased calls' items (§3.1.1); a plain delete outside erasure removes nothing.
  results.push(
    await claim(c, "0500: library comments are append-only, and erasure deletes them with the call's items", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000050${n}`;
      const [C, REP, S1, F1, I1, R1] = ["c1", "a1", "b1", "d1", "e1", "f1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0500 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${REP}','phone','2026-12-01T10:00:00Z')`);
      await c.query(`insert into library_folders (id, company_id, owner_id, is_company, name) values ('${F1}','${C}','${REP}',true,'Team')`);
      await c.query(`insert into library_items (id, company_id, folder_id, session_id, rep_id, added_by) values ('${I1}','${C}','${F1}','${S1}','${REP}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint m");
        try { await c.query(sql); await c.query("release savepoint m"); return false; } catch { await c.query("rollback to savepoint m"); return true; }
      };
      const add = (body) => `insert into library_item_comments (company_id, item_id, author_id, body) values ('${C}','${I1}','${REP}','${body}')`;
      must(!(await refused(add("Great close at the end"))), "a comment couldn't be added");
      must(await refused(add("")), "an empty comment was accepted");
      must(await refused(add("x".repeat(1001))), "a comment over 1000 characters was accepted");
      const bodies = async () => (await c.query(`select body from library_item_comments where item_id = '${I1}'`)).rows.map((r) => r.body);
      await c.query(`update library_item_comments set body = 'edited' where item_id = '${I1}'`);
      await c.query(`delete from library_item_comments where item_id = '${I1}'`);
      must(JSON.stringify(await bodies()) === '["Great close at the end"]', `a comment was edited or deleted outside erasure: ${JSON.stringify(await bodies())}`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${REP}','client_label','${"b".repeat(64)}','B…s')`);
      await c.query(`select rss_erase_sessions('${C}','${R1}', array['${S1}']::uuid[], '${REP}')`);
      must((await bodies()).length === 0, `erasure left the comments: ${JSON.stringify(await bodies())}`);
      must((await c.query(`select 1 from library_items where id = '${I1}'`)).rowCount === 0, "erasure left the library item");
    })
  );

  // §3.1.1 (founder picker 2026-12-13): erasure deletes manager comments on the erased calls — by score or by call —
  // with replies, revisions and mentions; another call's comments stay, and outside erasure nothing is deleted.
  results.push(
    await claim(c, "0501: erasure deletes the erased calls' recording comments, revisions and mentions, and nothing else", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000051${n}`;
      const [C, MGR, REP, S1, S2, P1, P2, K1, K2, K3, K4, R1] = ["c1", "a1", "a2", "b1", "b2", "d1", "d2", "e1", "e2", "e3", "e4", "f1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0501 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${MGR}','${C}','Member','admin','active'),('${REP}','${C}','Member','staff','active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${REP}','phone','2026-12-01T10:00:00Z'),('${S2}','${C}','${REP}','phone','2026-12-02T10:00:00Z')`);
      await c.query(`insert into pitch_scores (id, company_id, rep_id, session_id, recorded_at, rubric_version, qualifying, not_qualifying_reason) values ('${P1}','${C}','${REP}','${S1}', now(), 'attfiber-v1', true, null),('${P2}','${C}','${REP}','${S2}', now(), 'attfiber-v1', true, null)`);
      await c.query(`insert into recording_comments (id, company_id, pitch_id, session_id, author_id, timestamp_s, body, sent_to_rep, visibility, parent_id) values
        ('${K1}','${C}','${P1}',null,'${MGR}',65,'She said her husband decides','t','everyone',null),
        ('${K2}','${C}',null,'${S1}','${MGR}',90,'Call-keyed note','t','everyone',null),
        ('${K3}','${C}','${P1}',null,'${MGR}',65,'A reply','t','everyone','${K1}'),
        ('${K4}','${C}','${P2}',null,'${MGR}',10,'Other call','t','everyone',null)`);
      await c.query(`insert into recording_comment_revisions (company_id, comment_id, author_id, body) values ('${C}','${K1}','${MGR}','Earlier wording'),('${C}','${K4}','${MGR}','Other wording')`);
      await c.query(`insert into recording_comment_mentions (company_id, comment_id, user_id) values ('${C}','${K2}','${REP}'),('${C}','${K4}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const n = async (t) => Number((await c.query(`select count(*) n from ${t}`)).rows[0].n);
      const counts = async () => [await n(`recording_comments where company_id = '${C}'`), await n(`recording_comment_revisions where company_id = '${C}'`), await n(`recording_comment_mentions where company_id = '${C}'`)];
      await c.query(`delete from recording_comment_revisions where company_id = '${C}'`);
      await c.query(`delete from recording_comment_mentions where company_id = '${C}'`);
      await c.query(`update recording_comment_revisions set body = 'x' where company_id = '${C}'`);
      must(JSON.stringify(await counts()) === "[4,2,2]", `revisions or mentions changed outside erasure: ${JSON.stringify(await counts())}`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${MGR}','client_label','${"c".repeat(64)}','B…s')`);
      await c.query(`select rss_erase_sessions('${C}','${R1}', array['${S1}']::uuid[], '${MGR}')`);
      must(JSON.stringify(await counts()) === "[1,1,1]", `erasure left comments on the call or took another call's: ${JSON.stringify(await counts())}`);
      must((await c.query(`select 1 from recording_comments where id = '${K4}' and body = 'Other call'`)).rowCount === 1, "another call's comment was touched");
      must((await c.query(`select 1 from pitch_scores where id = '${P1}'`)).rowCount === 1, "erasure removed the score, a non-personal fact");
    })
  );

  // C-ENAB-14: a session scored in the lowest band tells each manager once per session.
  results.push(
    await claim(c, "0495: session_needs_coaching is a bell type, once per manager and session", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000010${n}`;
      const [C, MGR, REP, S1, S2] = ["c1", "a1", "a2", "b1", "b2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0495 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'), ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${MGR}','${C}','Member','admin','active'), ('${REP}','${C}','Member','staff','active')`);
      const refused = async (sql) => {
        await c.query("savepoint n");
        try { await c.query(sql); await c.query("release savepoint n"); return false; } catch { await c.query("rollback to savepoint n"); return true; }
      };
      const bell = (type, session) => `insert into manager_notifications (company_id, recipient_id, agent_id, session_id, type, payload) values ('${C}','${MGR}','${REP}','${session}','${type}','{"total":31,"band":"needs_coaching"}')`;
      must(!(await refused(bell("session_needs_coaching", S1))), "the needs-coaching type was refused");
      must(await refused(bell("session_needs_coaching", S1)), "the same session told the same manager twice");
      must(!(await refused(bell("session_needs_coaching", S2))), "another session couldn't tell them");
      must(!(await refused(bell("strong_session", S1))), "an earlier type was refused");
      must(await refused(bell("session_needs_help", S2)), "an unknown type was accepted");
      await c.query(`set local session_replication_role = origin`);
    })
  );

  // C-DEAL-54 / C-DEAL-27: a contact change on a deal tells each person once per deal and contact event.
  results.push(
    await claim(c, "0487: contact_changed is a bell type, once per person, deal and contact event", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000009${n}`;
      const [C, REP] = ["c1", "a1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0487 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const bell = (deal, ev) => `insert into manager_notifications (company_id, recipient_id, agent_id, type, payload) values ('${C}','${REP}','${REP}','contact_changed','${JSON.stringify({ deal_id: deal, contact_id: "k1", event_id: ev, change: "left", champion: true })}')`;
      must(!(await refused(bell("d1", "9"))), "the contact-changed type was refused");
      must(await refused(bell("d1", "9")), "the same deal and event told the same person twice");
      must(!(await refused(bell("d1", "10"))), "a later change couldn't tell them again");
      must(!(await refused(bell("d2", "9"))), "the same change couldn't tell them about another deal");
      must(!(await refused(`insert into manager_notifications (company_id, recipient_id, agent_id, type, payload) values ('${C}','${REP}','${REP}','contract_missing','{"deal_id":"d1","stage_id":"s1"}')`)), "an earlier type was refused");
    })
  );

  // C-DEAL-26: a deal's contract is a fixed status on its log; a stage may need one; the bell tells once per deal and stage.
  results.push(
    await claim(c, "0485: contract statuses, needs_contract on a stage, and contract_missing once per person, deal and stage", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000008${n}`;
      const [C, REP, P] = ["c1", "a1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0485 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','admin','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const ev = (v) => `insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','contract','${v}','${REP}')`;
      must(!(await refused(ev('{"status":"drafted"}'))), "a drafted contract was refused");
      must(!(await refused(ev('{"status":null}'))), "clearing the contract was refused");
      must(await refused(ev('{"status":"approved"}')), "an unknown contract status was stored");
      must(await refused(ev('{"status":"sent","file":"x.pdf"}')), "a contract event carried more than its status");
      const list = (stages) => `insert into deal_stage_lists (company_id, stages, actor_id) values ('${C}','${JSON.stringify(stages)}','${REP}')`;
      must(!(await refused(list([{ name: "Discovery", kind: "open" }, { name: "Contract", kind: "open", needs_contract: true }]))), "a stage needing a contract was refused");
      must(await refused(list([{ name: "Contract", kind: "open", needs_contract: "yes" }])), "a non-boolean needs_contract was stored");
      const bell = (deal, stage) => `insert into manager_notifications (company_id, recipient_id, agent_id, type, payload) values ('${C}','${REP}','${REP}','contract_missing','${JSON.stringify({ deal_id: deal, stage_id: stage })}')`;
      must(!(await refused(bell("d1", "s2"))), "the contract alert type was refused");
      must(await refused(bell("d1", "s2")), "the same deal and stage told the same person twice");
      must(!(await refused(bell("d1", "s3"))), "a later stage couldn't tell them again");
    })
  );

  // C-CS-08: a manager sets the onboarding steps; a rep can't; a step is marked on an account its marker can see; append-only.
  results.push(
    await claim(c, "0541: managers set onboarding steps; steps are marked only on a visible account, as yourself; append-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000009${n}`;
      const [C, C2, MGR, REP, PEER, X, A] = ["c1", "c2", "a1", "a2", "a3", "a4", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0541 Co'),('${C2}','Claim 0541 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${PEER}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values
        ('${MGR}','${C}','Member','admin','active'), ('${REP}','${C}','Member','staff','active'),
        ('${PEER}','${C}','Member','staff','active'), ('${X}','${C2}','Member','admin','active')`);
      await c.query(`insert into accounts (id, company_id, created_by) values ('${A}','${C}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
      const refused = async (sql) => {
        await c.query("savepoint o");
        try { await c.query(sql); await c.query("release savepoint o"); return false; } catch { await c.query("rollback to savepoint o"); return true; }
      };
      const list = (who, steps) => `insert into onboarding_step_lists (company_id, steps, actor_id) values ('${C}','${JSON.stringify(steps)}','${who}')`;
      const mark = (who, step, done) => `insert into account_onboarding_events (company_id, account_id, step, done, actor_id) values ('${C}','${A}','${step}',${done},'${who}')`;
      await as(MGR);
      must(!(await refused(list(MGR, ["Kickoff", "Set up", "Live"]))), "a manager couldn't set the onboarding steps");
      must(await refused(list(MGR, ["Kickoff", " kickoff "])), "a step named twice was stored");
      must(await refused(list(MGR, [])), "an empty step list was stored");
      await as(REP);
      must(await refused(list(REP, ["Mine"])), "a rep set the onboarding steps");
      must(!(await refused(mark(REP, "Kickoff", true))), "the account's rep couldn't mark a step");
      must(!(await refused(mark(REP, "kickoff ", false))), "the account's rep couldn't unmark a step");
      must(await refused(mark(MGR, "Set up", true)), "a step was marked as someone else");
      await c.query(`update account_onboarding_events set done = true where account_id = '${A}'`);
      const cur = (await c.query(`select step, done from account_onboarding_current where account_id = '${A}'`)).rows;
      must(cur.length === 1 && cur[0].done === false, `the latest mark should decide and rows stay unchanged: ${JSON.stringify(cur)}`);
      await as(PEER);
      must(await refused(mark(PEER, "Live", true)), "a rep marked a step on an account they can't see");
      const peerSees = (await c.query(`select count(*)::int n from account_onboarding_events where account_id = '${A}'`)).rows[0].n;
      must(peerSees === 0, "a rep read the onboarding of an account they can't see");
      await as(X);
      const other = (await c.query(`select count(*)::int n from onboarding_step_lists where company_id = '${C}'`)).rows[0].n;
      must(other === 0, "another company read these onboarding steps");
      await c.query(`reset role`);
    })
  );

  // C-CI-56: a manager titles a topic for the company; a rep can't; titles are append-only and the label lower-cased.
  results.push(
    await claim(c, "0484: managers give topics the company's titles; reps can't; append-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000007${n}`;
      const [C, C2, MGR, REP, X] = ["c1", "c2", "a1", "a2", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0484 Co'),('${C2}','Claim 0484 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values
        ('${MGR}','${C}','Member','admin','active'), ('${REP}','${C}','Member','staff','active'), ('${X}','${C2}','Member','admin','active')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      const refused = async (sql) => {
        await c.query("savepoint t");
        try { await c.query(sql); await c.query("release savepoint t"); return false; } catch { await c.query("rollback to savepoint t"); return true; }
      };
      const title = (who, label, t) => `insert into topic_titles (company_id, ai_label, title, created_by) values ('${C}','${label}',${t === null ? "null" : `'${t}'`},'${who}')`;
      await as(MGR);
      must(!(await refused(title(MGR, "pricing", "Commercials"))), "a manager couldn't title a topic");
      must(!(await refused(title(MGR, "pricing", null))), "a manager couldn't return a topic to the AI's label");
      must(await refused(title(MGR, "Pricing", "X")), "a label not lower-cased was stored");
      must(await refused(title(REP, "pricing", "X")), "a manager wrote a title as someone else");
      await c.query(`update topic_titles set title = 'Changed' where ai_label = 'pricing'`);
      const n = (await c.query(`select count(*)::int n from topic_titles where company_id = '${C}' and title = 'Changed'`)).rows[0].n;
      must(n === 0, "a title was changed in place");
      await as(REP);
      must(await refused(title(REP, "pricing", "Mine")), "a rep titled a topic");
      const seen = (await c.query(`select count(*)::int n from topic_titles where company_id = '${C}'`)).rows[0].n;
      must(seen === 2, `the company should read its titles: ${seen}`);
      await as(X);
      const other = (await c.query(`select count(*)::int n from topic_titles where company_id = '${C}'`)).rows[0].n;
      must(other === 0, "another company read these titles");
      await c.query(`reset role`);
    })
  );

  // C-CI-53: a manager reviews a hit they may read; a rep can't; a hit is reviewed only under its own tracker; append-only.
  results.push(
    await claim(c, "0483: managers review hits they may read, under the hit's tracker; reviews are append-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000006${n}`;
      const [C, CEO, MGR, REP, PEER, T1, T2, S1, S2] = ["c1", "a0", "a1", "a2", "a3", "f1", "f2", "d1", "d2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0483 Co')`);
      await c.query(`insert into auth.users (id) values ('${CEO}'),('${MGR}'),('${REP}'),('${PEER}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${CEO}','${C}','CEO',null,'active',null), ('${MGR}','${C}','Member','admin','active','${CEO}'),
        ('${REP}','${C}','Member','staff','active','${MGR}'), ('${PEER}','${C}','Member','staff','active','${CEO}')`);
      await c.query(`insert into keyword_trackers (id, company_id, created_by, name, phrases) values ('${T1}','${C}','${MGR}','Anyone else','{anyone else}'),('${T2}','${C}','${MGR}','Budget','{budget}')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${REP}','phone','2026-12-10T10:00:00Z'),('${S2}','${C}','${PEER}','phone','2026-12-10T11:00:00Z')`);
      const H1 = (await c.query(`insert into tracker_hits (tracker_id, session_id, company_id, rep_id, seq, speaker, matched, transcript_version) values ('${T1}','${S1}','${C}','${REP}',1,'rep','anyone else',1) returning id`)).rows[0].id;
      const H2 = (await c.query(`insert into tracker_hits (tracker_id, session_id, company_id, rep_id, seq, speaker, matched, transcript_version) values ('${T1}','${S2}','${C}','${PEER}',1,'rep','anyone else',1) returning id`)).rows[0].id;
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`set local "request.jwt.claim.sub" = '${u}'`);
      const refused = async (sql) => {
        await c.query("savepoint r");
        try { await c.query(sql); await c.query("release savepoint r"); return false; } catch { await c.query("rollback to savepoint r"); return true; }
      };
      const review = (who, hit, tracker, verdict = "right") => `insert into tracker_hit_reviews (company_id, tracker_id, hit_id, verdict, reviewer_id) values ('${C}','${tracker}',${hit},'${verdict}','${who}')`;
      await as(MGR);
      must(!(await refused(review(MGR, H1, T1))), "the rep's manager couldn't review a hit on their rep's call");
      must(!(await refused(review(MGR, H1, T1, "wrong"))), "a changed mind couldn't be appended");
      must(await refused(review(MGR, H2, T1)), "a manager reviewed a hit on a call outside their tree");
      must(await refused(review(MGR, H1, T2)), "a hit was reviewed under another tracker");
      must(await refused(review(REP, H1, T1)), "a manager wrote a review as someone else");
      const n = (await c.query(`select count(*)::int n from tracker_hit_reviews where hit_id = ${H1}`)).rows[0].n;
      must(n === 2, `the manager should read both reviews: ${n}`);
      await c.query(`update tracker_hit_reviews set verdict = 'right' where hit_id = ${H1}`);
      await c.query(`delete from tracker_hit_reviews where hit_id = ${H1}`);
      const after = (await c.query(`select count(*)::int n from tracker_hit_reviews where hit_id = ${H1} and verdict = 'wrong'`)).rows[0].n;
      must(after === 1, "a review was changed or deleted in place");
      await as(REP);
      must(await refused(review(REP, H1, T1)), "a rep reviewed a hit");
      const seen = (await c.query(`select count(*)::int n from tracker_hit_reviews where hit_id = ${H1}`)).rows[0].n;
      must(seen === 0, "a rep read the reviews");
      await c.query(`reset role`);
    })
  );

  // C-DEAL-77: a stage's checklist of trackers gates a person's move into it; the database decides.
  results.push(
    await claim(c, "0482: a person moves a deal into a gated stage only once its trackers were heard", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000004${n}`;
      const [C, REP, T1, T2, T3, S1, P, P2] = ["c1", "a1", "f1", "f2", "f3", "d1", "b1", "b2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0482 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`insert into keyword_trackers (id, company_id, created_by, name, phrases, active, draft) values
        ('${T1}','${C}','${REP}','Anyone else','{anyone else}',true,false),
        ('${T2}','${C}','${REP}','Switched off','{x}',false,false),
        ('${T3}','${C}','${REP}','Draft','{y}',true,true)`);
      const stages = JSON.stringify([{ id: "s1", name: "Discovery", kind: "open" }, { id: "s2", name: "Contract", kind: "open", requires: [T1, T2, T3] }]);
      await c.query(`insert into deal_stage_lists (company_id, stages, actor_id) values ('${C}','${stages}','${REP}')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}'),('${P2}','${C}','${REP}','${REP}')`);
      await c.query(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values
        ('${P}','${C}','stage','{"status":"open","label":"Discovery"}','${REP}'),('${P2}','${C}','stage','{"status":"open","label":"Discovery"}','${REP}')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${REP}','phone','2026-12-10T10:00:00Z')`);
      await c.query(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P}','${S1}','${C}','${REP}')`);
      // The call was re-transcribed: version 2 is current. "Anyone else" was heard only on version 1.
      await c.query(`insert into session_interaction_stats (session_id, company_id, rep_id, transcript_version, estimated, longest_rep_monologue_ms, longest_customer_story_ms) values
        ('${S1}','${C}','${REP}',1,false,0,0),('${S1}','${C}','${REP}',2,false,0,0)`);
      await c.query(`insert into tracker_hits (tracker_id, session_id, company_id, rep_id, seq, speaker, matched, transcript_version) values ('${T1}','${S1}','${C}','${REP}',1,'rep','anyone else',1)`);
      await c.query(`set local session_replication_role = origin`);
      const code = async (sql) => {
        await c.query("savepoint g");
        try { await c.query(sql); await c.query("release savepoint g"); return null; } catch (e) { await c.query("rollback to savepoint g"); return e.code ?? "error"; }
      };
      // The list check: a checklist must be tracker ids.
      must((await code(`insert into deal_stage_lists (company_id, stages, actor_id) values ('${C}','[{"name":"A","kind":"open","requires":["budget"]}]','${REP}')`)) !== null, "a checklist of non-ids was accepted");
      const missing = (await c.query(`select rss_stage_missing('${P}','Contract') m`)).rows[0].m;
      must(JSON.stringify(missing) === JSON.stringify([T1]), `missing should be only the live tracker heard on an old version: ${JSON.stringify(missing)}`);
      const move = (pid) => `insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${pid}','${C}','stage','{"status":"open","label":"contract"}','${REP}')`;
      await c.query(`set local "request.jwt.claim.sub" = '${REP}'`);
      must((await code(move(P))) === "RSG77", "a person moved a deal into Contract with its checklist unmet");
      must((await code(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','stage','{"status":"open","label":"Discovery"}','${REP}')`)) === null, "saving the stage the deal is already in was refused");
      await c.query(`set local "request.jwt.claim.sub" = ''`);
      must((await code(move(P2))) === null, "a write with no person (a sync) was refused");
      await c.query(`insert into tracker_hits (tracker_id, session_id, company_id, rep_id, seq, speaker, matched, transcript_version) values ('${T1}','${S1}','${C}','${REP}',1,'rep','anyone else',2)`);
      await c.query(`set local "request.jwt.claim.sub" = '${REP}'`);
      must((await code(move(P))) === null, "the move was refused after the tracker was heard on the current transcript");
      await c.query(`set local "request.jwt.claim.sub" = ''`);
    })
  );

  // C-ENG-50: the "is back" bell alert is a known type, and one deal and contact tells each person once.
  results.push(
    await claim(c, "0481: deal_back is accepted once per person, deal and contact", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, REP] = ["dd", "ad"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0481 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const bell = (type, deal, at) => `insert into manager_notifications (company_id, recipient_id, agent_id, type, payload) values ('${C}','${REP}','${REP}','${type}','${JSON.stringify({ deal_id: deal, back_at: at, close_date: at })}')`;
      must(!(await refused(bell("deal_back", "d1", "2026-12-13T09:00:00Z"))), "the is-back alert type was refused");
      must(await refused(bell("deal_back", "d1", "2026-12-13T09:00:00Z")), "the same contact told the same person twice");
      must(!(await refused(bell("deal_back", "d1", "2027-01-20T09:00:00Z"))), "a later return couldn't tell them again");
      must(!(await refused(bell("renewal_due", "d1", "2027-01-10"))), "the 0481 type list dropped an earlier type");
    })
  );

  // C-ACCT-08: the renewal bell alert is a known type, and one deal and close date tells each person once.
  results.push(
    await claim(c, "0479: renewal_due is accepted once per person, deal and close date", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, REP] = ["ca", "aa"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0479 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const bell = (type, deal, date) => `insert into manager_notifications (company_id, recipient_id, agent_id, type, payload) values ('${C}','${REP}','${REP}','${type}','${JSON.stringify({ deal_id: deal, close_date: date })}')`;
      must(!(await refused(bell("renewal_due", "d1", "2027-01-10"))), "the renewal alert type was refused");
      must(await refused(bell("renewal_due", "d1", "2027-01-10")), "the same renewal told the same person twice");
      must(!(await refused(bell("renewal_due", "d1", "2027-02-10"))), "a moved close date couldn't tell them again");
      must(!(await refused(bell("renewal_due", "d2", "2027-01-10"))), "another deal on the same date was refused");
      must(!(await refused(bell("account_churn_risk", "d1", "2027-01-10"))), "the 0479 type list dropped an earlier type");
    })
  );

  // C-ACCT-07: the churn-risk bell alert is a known type, and one brief tells each person once.
  results.push(
    await claim(c, "0477: account_churn_risk is accepted once per person, account and brief", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, REP] = ["c7", "a8"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0477 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const bell = (type, at) => `insert into manager_notifications (company_id, recipient_id, agent_id, type, payload) values ('${C}','${REP}','${REP}','${type}','${JSON.stringify({ account_id: "acc1", brief_at: at })}')`;
      must(!(await refused(bell("account_churn_risk", "2026-12-13T10:00:00Z"))), "the churn alert type was refused");
      must(await refused(bell("account_churn_risk", "2026-12-13T10:00:00Z")), "the same brief told the same person twice");
      must(!(await refused(bell("account_churn_risk", "2026-12-20T10:00:00Z"))), "a later brief couldn't tell them again");
      must(await refused(bell("account_churn_maybe", "2026-12-13T10:00:00Z")), "an unknown type was accepted");
    })
  );

  // C-DEAL-13: a deal type is one of three fixed values, or null (a clear), and nothing else.
  results.push(
    await claim(c, "0476: a deal type is new business, upsell, renewal or a clear, nothing else", async () => {
      const id = (n) => `fd000000-0000-4000-8000-0000000004${n}`;
      const [C, REP, P] = ["c6", "a7", "b6"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0476 Co')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${REP}','${C}','Member','staff','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const ev = (value) => `insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','deal_type',${value === null ? "null" : `'${JSON.stringify(value)}'`},'${REP}')`;
      for (const t of ["new_business", "upsell", "renewal"]) must(!(await refused(ev({ type: t }))), `${t} was refused`);
      must(!(await refused(ev({ type: null }))), "a clear was refused");
      must(await refused(ev({ type: "partner" })), "an unknown type was accepted");
      must(await refused(ev({ type: "upsell", note: "x" })), "an extra key was accepted");
      must(await refused(ev({})), "a value with no type was accepted");
      must(await refused(ev(null)), "a null value was accepted");
    })
  );

  // ── CLAIM — notes on a deal and a contact (0464) ─────────────────────────────────────────────────────────────
  //
  // C-DEAL-09, C-ACCT-18. Whoever sees the deal or contact writes notes; another company, or someone who can't see it,
  // can't; only the author removes one; nothing is edited. §3.1.1: erasure's rename of a deal or contact blanks its
  // notes (trigger), and the mention step lists and blanks any note naming the customer.
  results.push(
    await claim(c, "0464: notes follow who sees the deal or contact; only the author removes; erasure blanks them", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000004${n}`;
      const [C, C2, REP, PEER, X, P, P2, K, R1] = ["c1", "c2", "a1", "a2", "a3", "b1", "b2", "d1", "e1"].map(id);
      const hash = "a".repeat(64);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0464 Co'),('${C2}','Claim 0464 Other')`);
      await c.query(`insert into auth.users (id) values ('${REP}'),('${PEER}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values
        ('${REP}','${C}','Member','staff','active'), ('${PEER}','${C}','Member','staff','active'), ('${X}','${C2}','Member','admin','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}'),('${P2}','${C}','${REP}','${REP}')`);
      await c.query(`insert into contacts (id, company_id, created_by) values ('${K}','${C}','${REP}')`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${REP}','client_label','${hash}','B…s')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const note = (subject, sid, body, u = REP, co = C) => `insert into subject_notes (company_id, subject, subject_id, action, body, actor_id) values ('${co}','${subject}','${sid}','write','${body}','${u}')`;

      await as(REP);
      must(!(await refused(note("deal", P, "Spoke with Betty Ross, budget in Q1"))), "the deal's rep couldn't write a note");
      must(!(await refused(note("deal", P, "Second look next week"))), "a second note was refused");
      must(!(await refused(note("contact", K, "Prefers mornings"))), "the contact's creator couldn't write a note");
      must(await refused(note("deal", P, "   ")), "a blank note was accepted");
      must(await refused(note("deal", P, "x", PEER)), "a note was written as someone else");
      await as(PEER);
      must(await refused(note("deal", P, "peer note", PEER)), "a teammate who can't see the deal wrote on it");
      must((await c.query(`select 1 from subject_notes_current where subject_id = '${P}'`)).rowCount === 0, "a teammate who can't see the deal read its notes");
      await as(X);
      must(await refused(note("deal", P, "x", X, C2)), "another company wrote on the deal");
      must((await c.query(`select 1 from subject_notes_current`)).rowCount === 0, "another company read the notes");

      await as(REP);
      const first = (await c.query(`select id from subject_notes_current where subject_id = '${P}' order by id limit 1`)).rows[0].id;
      const rm = (nid, u = REP, sid = P) => `insert into subject_notes (company_id, subject, subject_id, action, note_id, actor_id) values ('${C}','deal','${sid}','remove',${nid},'${u}')`;
      must(await refused(rm(first, REP, P2)), "a remove pointed at another deal's subject");
      must(!(await refused(rm(first))), "the author couldn't remove their note");
      must((await c.query(`select 1 from subject_notes_current where subject_id = '${P}'`)).rowCount === 1, "a removed note still shows");
      await c.query(`update subject_notes set body = 'edited' where subject_id = '${P}'`);
      await c.query(`delete from subject_notes where subject_id = '${P}'`);
      await c.query(`reset role`);
      must(Number((await c.query(`select count(*) n from subject_notes where subject_id = '${P}' and body like 'Spoke%'`)).rows[0].n) === 1, "a note was edited or deleted outside erasure");

      // A name event "(erased on request)" outside erasure blanks nothing.
      await c.query(`insert into contact_events (contact_id, company_id, kind, value, actor_id) values ('${K}','${C}','name','{"text":"(erased on request)"}','${REP}')`);
      must(Number((await c.query(`select count(*) n from subject_notes where subject_id = '${K}' and body = '[erased]'`)).rows[0].n) === 0, "a plain rename blanked notes");
      // Erasure's rename of the contact blanks its notes.
      await c.query(`select set_config('rss.erasure', 'on', true)`);
      await c.query(`insert into contact_events (contact_id, company_id, kind, value, actor_id) values ('${K}','${C}','name','{"text":"(erased on request)"}','${REP}')`);
      await c.query(`select set_config('rss.erasure', '', true)`);
      must(Number((await c.query(`select count(*) n from subject_notes where subject_id = '${K}' and action = 'write' and body = '[erased]'`)).rows[0].n) === 1, "erasure's rename left the contact's note");

      // The mention step lists and blanks the deal note naming her (and the removed one too), and only those.
      const found = (await c.query(`select entity, subject_id from rss_erasure_brief_matches('${C}','client_label','betty ross')`)).rows;
      must(found.length === 1 && found[0].entity === "deal_note" && found[0].subject_id === P, `find listed ${JSON.stringify(found)}`);
      const n = Number((await c.query(`select rss_erase_brief_mentions('${C}','${R1}','client_label','betty ross','${REP}', true) n`)).rows[0].n);
      must(n === 1, `blanked ${n}, expected 1`);
      must(Number((await c.query(`select count(*) n from subject_notes where subject_id = '${P}' and body = '[erased]'`)).rows[0].n) === 1, "the note naming her was kept");
      must(Number((await c.query(`select count(*) n from subject_notes where subject_id = '${P}' and body = 'Second look next week'`)).rows[0].n) === 1, "a note not naming her was blanked");
    })
  );

  // C-ACCT-21: notes on an account follow who sees the account (its creator, or someone who sees a deal on it); another
  // company can't; §3.1.1: erasure's rename of the account blanks its notes, and the mention step lists them as account_note.
  results.push(
    await claim(c, "0503: account notes follow who sees the account; erasure blanks them by rename and by mention", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000053${n}`;
      const [C, C2, REP, PEER, X, A, R1] = ["c1", "c2", "a1", "a2", "a3", "b1", "e1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0503 Co'),('${C2}','Claim 0503 Other')`);
      await c.query(`insert into auth.users (id) values ('${REP}'),('${PEER}'),('${X}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values
        ('${REP}','${C}','Member','staff','active'), ('${PEER}','${C}','Member','staff','active'), ('${X}','${C2}','Member','admin','active')`);
      await c.query(`insert into accounts (id, company_id, created_by) values ('${A}','${C}','${REP}')`);
      await c.query(`insert into account_events (account_id, company_id, kind, value, actor_id) values ('${A}','${C}','name','{"text":"Acme"}','${REP}')`);
      await c.query(`insert into erasure_requests (id, company_id, requested_by, match_kind, match_hash, match_hint) values ('${R1}','${C}','${REP}','client_label','${"d".repeat(64)}','B…s')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const note = (body, u = REP, co = C) => `insert into subject_notes (company_id, subject, subject_id, action, body, actor_id) values ('${co}','account','${A}','write','${body}','${u}')`;

      await as(REP);
      must(!(await refused(note("Betty Ross signs off on renewals"))), "the account's creator couldn't write a note");
      must(!(await refused(note("Board meets in March"))), "a second account note was refused");
      must(await refused(`insert into subject_notes (company_id, subject, subject_id, action, body, actor_id) values ('${C}','team','${A}','write','x','${REP}')`), "an unknown subject was accepted");
      await as(PEER);
      must(await refused(note("peer note", PEER)), "a teammate who can't see the account wrote on it");
      must((await c.query(`select 1 from subject_notes_current where subject_id = '${A}'`)).rowCount === 0, "a teammate who can't see the account read its notes");
      await as(X);
      must(await refused(note("x", X, C2)), "another company wrote on the account");
      await c.query(`reset role`);

      const found = (await c.query(`select entity, subject_id, subject_name from rss_erasure_brief_matches('${C}','client_label','betty ross')`)).rows;
      must(found.length === 1 && found[0].entity === "account_note" && found[0].subject_id === A && found[0].subject_name === "Acme", `find listed ${JSON.stringify(found)}`);
      const blank = async () => Number((await c.query(`select count(*) n from subject_notes where subject_id = '${A}' and body = '[erased]'`)).rows[0].n);
      // A plain rename to the erasure text outside erasure blanks nothing; erasure's rename blanks every note on it.
      await c.query(`insert into account_events (account_id, company_id, kind, value, actor_id) values ('${A}','${C}','name','{"text":"(erased on request)"}','${REP}')`);
      must((await blank()) === 0, "a plain rename blanked account notes");
      await c.query(`select set_config('rss.erasure', 'on', true)`);
      await c.query(`insert into account_events (account_id, company_id, kind, value, actor_id) values ('${A}','${C}','name','{"text":"(erased on request)"}','${REP}')`);
      await c.query(`select set_config('rss.erasure', '', true)`);
      must((await blank()) === 2, `erasure's rename left account notes: ${await blank()} blanked`);
    })
  );

  // ── CLAIM — do-not-contact on the contact (0465) ─────────────────────────────────────────────────────────────
  //
  // C-ENG-23: anyone who sees the contact turns the flag on; only a manager turns it off; the value is { on: bool } only.
  results.push(
    await claim(c, "0465: anyone marks do-not-contact; only a manager clears it; the flag is a yes/no only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000005${n}`;
      const [C, MGR, REP, K, P] = ["c1", "a1", "a2", "d1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0465 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active','${MGR}')`);
      await c.query(`insert into contacts (id, company_id, created_by) values ('${K}','${C}','${REP}')`);
      // On the rep's deal, so the rep's manager sees the contact (contacts' RLS, through the deal).
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`insert into deal_contacts (prospect_id, contact_id, company_id, role, actor_id) values ('${P}','${K}','${C}','champion','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      await as(MGR);
      must((await c.query(`select 1 from contacts where id = '${K}'`)).rowCount === 1, "setup: the manager can't see the contact");
      const flag = (value, u) => `insert into contact_events (contact_id, company_id, kind, value, actor_id) values ('${K}','${C}','do_not_contact','${JSON.stringify(value)}','${u}')`;
      await as(REP);
      must(!(await refused(flag({ on: true }, REP))), "the rep couldn't mark do-not-contact");
      must(await refused(flag({ on: false }, REP)), "a rep cleared do-not-contact");
      must(await refused(flag({ on: "yes" }, REP)), "a non-boolean flag was accepted");
      must(await refused(flag({ on: true, why: "asked" }, REP)), "free text on the flag was accepted");
      await as(MGR);
      must(!(await refused(flag({ on: false }, MGR))), "a manager couldn't clear do-not-contact");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — email templates and snippets (0466) ─────────────────────────────────────────────────────────────
  //
  // C-ENG-18: a rep keeps personal templates nobody else sees; only a manager makes or changes a company one; a version
  // can't move a template to another owner or kind; a removed row takes it off the current list; nothing is updated.
  results.push(
    await claim(c, "0466: personal templates stay private; only managers make company ones; versions keep owner and kind", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000006${n}`;
      const [C, MGR, REP, REP2, T1, T2] = ["c1", "a1", "a2", "a3", "e1", "e2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0466 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${REP2}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active','${MGR}'),
        ('${REP2}','${C}','Member','staff','active','${MGR}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const row = (t, owner, actor, kind, co, body, removed = false) =>
        `insert into email_templates (template_id, company_id, owner_id, actor_id, kind, is_company, name, subject, body, removed)
         values ('${t}','${C}','${owner}','${actor}','${kind}',${co},'n',null,${body === null ? "null" : `'${body}'`},${removed})`;
      await as(REP);
      must(!(await refused(row(T1, REP, REP, "snippet", false, "Thanks"))), "a rep couldn't keep a personal snippet");
      must(await refused(row(T2, REP, REP, "template", true, "Hi")), "a rep made a company template");
      must(await refused(row(T1, REP, REP, "template", false, "Hi")), "a version changed the kind");
      must(await refused(row(T1, REP, REP, "snippet", false, " ")), "an empty body was accepted");
      // 0475: a call script carries a persona; nothing else may, and a script has no subject.
      const T3 = "00000000-0000-4000-8000-000000004753";
      must(!(await refused(`insert into email_templates (template_id, company_id, owner_id, actor_id, kind, is_company, name, subject, body, persona)
         values ('${T3}','${C}','${REP}','${REP}','script',false,'n',null,'Ask about {company}','VP Operations')`)), "a rep couldn't keep a call script");
      must((await c.query(`select persona from email_templates_current where template_id = '${T3}'`)).rows[0]?.persona === "VP Operations", "the script's persona isn't on the current list");
      must(await refused(`insert into email_templates (template_id, company_id, owner_id, actor_id, kind, is_company, name, subject, body, persona)
         values (gen_random_uuid(),'${C}','${REP}','${REP}','template',false,'n','s','Hi','VP Operations')`), "an email template took a persona");
      must(await refused(`insert into email_templates (template_id, company_id, owner_id, actor_id, kind, is_company, name, subject, body)
         values (gen_random_uuid(),'${C}','${REP}','${REP}','script',false,'n','Subject','Hi')`), "a call script took a subject");
      await as(REP2);
      must((await c.query(`select 1 from email_templates_current where template_id = '${T1}'`)).rowCount === 0, "another rep saw a personal snippet");
      must(await refused(row(T1, REP, REP2, "snippet", false, "Mine now")), "another rep wrote a version of someone's snippet");
      await as(MGR);
      must(!(await refused(row(T2, MGR, MGR, "template", true, "Hi {first_name}"))), "a manager couldn't make a company template");
      must(await refused(row(T1, REP, MGR, "snippet", false, "x")), "a manager edited a rep's personal snippet");
      await as(REP2);
      must((await c.query(`select 1 from email_templates_current where template_id = '${T2}'`)).rowCount === 1, "a rep can't see the company template");
      must(await refused(row(T2, MGR, REP2, "template", true, "changed")), "a rep changed a company template");
      await c.query(`update email_templates set body = 'x' where template_id = '${T2}'`);
      await c.query(`delete from email_templates where template_id = '${T2}'`);
      await as(MGR);
      must(Number((await c.query(`select count(*) n from email_templates where template_id = '${T2}' and body = 'Hi {first_name}'`)).rows[0].n) === 1, "a template row was updated or deleted");
      must(await refused(row(T2, REP, MGR, "template", true, "x")), "a version moved the template to another owner");
      must(!(await refused(row(T2, MGR, MGR, "template", true, null, true))), "a manager couldn't remove a company template");
      must((await c.query(`select 1 from email_templates_current where template_id = '${T2}'`)).rowCount === 0, "a removed template stayed on the list");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — replies on a call comment (0467) ───────────────────────────────────────────────────────────────
  //
  // C-CI-28: a reply copies its thread's call, point, sent flag and who-can-read, so exactly the thread's readers read
  // it; one level only; a mismatched reply is refused; the writer is service-role only.
  results.push(
    await claim(c, "0467: a reply is read by exactly the thread's readers; one level; must match its parent; writer is service-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000007${n}`;
      const [C, MGR, MGR2, MGR3, REP, PEER, P, K1, K2] = ["c1", "a1", "a2", "a3", "a4", "a5", "b1", "d1", "d2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0467 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${MGR2}'),('${MGR3}'),('${REP}'),('${PEER}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${MGR2}','${C}','Member','admin','active',null), ('${MGR3}','${C}','Member','admin','active',null),
        ('${REP}','${C}','Member','staff','active',null), ('${PEER}','${C}','Member','staff','active',null)`);
      // No reporting lines: the tree is off, so every manager can open the call and only the named rule narrows it.
      await c.query(`insert into pitch_scores (id, company_id, rep_id, recorded_at, rubric_version, qualifying, not_qualifying_reason) values ('${P}','${C}','${REP}', now(), 'v1', true, null)`);
      await c.query(`insert into recording_comments (id, company_id, pitch_id, author_id, timestamp_s, body, sent_to_rep, visibility) values
        ('${K1}','${C}','${P}','${MGR}',65,'Nice open',true,'everyone'), ('${K2}','${C}','${P}','${MGR}',90,'Between us',false,'named')`);
      await c.query(`insert into recording_comment_mentions (company_id, comment_id, user_id) values ('${C}','${K2}','${MGR2}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      // The rep's reply (written by the service-role writer, as the route does): copies the thread.
      const r1 = (await c.query(`select rss_insert_reply('${K1}', '${REP}', 'Thanks, will do', '{}'::uuid[]) id`)).rows[0].id;
      const row = (await c.query(`select pitch_id, timestamp_s, sent_to_rep, visibility, parent_id from recording_comments where id = '${r1}'`)).rows[0];
      must(row.pitch_id === P && row.timestamp_s === 65 && row.sent_to_rep === true && row.visibility === "everyone" && row.parent_id === K1, "the reply didn't copy its thread");
      // A named thread: named to the same people plus whoever started it.
      const r2 = (await c.query(`select rss_insert_reply('${K2}', '${MGR2}', 'Agreed', array['${MGR}']::uuid[]) id`)).rows[0].id;
      must(await refused(`select rss_insert_reply('${r1}', '${MGR}', 'nested', '{}'::uuid[])`), "a reply to a reply was accepted");
      must(await refused(`insert into recording_comments (company_id, pitch_id, author_id, timestamp_s, body, sent_to_rep, visibility, parent_id) values ('${C}','${P}','${MGR}',10,'moved','t','everyone','${K1}')`), "a reply at another point than its thread was accepted");
      must(await refused(`insert into recording_comments (company_id, pitch_id, author_id, timestamp_s, body, sent_to_rep, visibility, parent_id) values ('${C}','${P}','${MGR}',65,'wider','t','everyone','${K2}')`), "a reply wider than its thread was accepted");
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const sees = async (u, cid) => {
        await as(u);
        const n = (await c.query(`select count(*)::int n from recording_comments where id = '${cid}'`)).rows[0].n;
        await c.query(`reset role`);
        return n === 1;
      };
      must(await sees(REP, r1) && await sees(MGR, r1), "the thread's readers can't read the reply");
      must(!(await sees(PEER, r1)), "another rep read a reply on someone else's call");
      must(await sees(MGR2, r2), "the reply's author can't read their reply on a named thread");
      must(await sees(MGR, r2), "the thread's starter can't read a reply on their named thread");
      must(!(await sees(MGR3, r2)) && !(await sees(REP, r2)), "someone not named read a reply on a named thread");
      await as(REP);
      must(await refused(`select rss_insert_reply('${K1}', '${REP}', 'direct', '{}'::uuid[])`), "a signed-in user ran the service-only reply writer");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — comments on a call with no score (0468) ────────────────────────────────────────────────────────
  //
  // C-CI-28: a comment can name the call alone; the call's owner reads it once sent, a manager the tree allows reads it,
  // another rep doesn't; a scored comment is stamped with its score's call; a call that isn't the score's or the
  // company's is refused; a reply copies the call; the writer is service-role only.
  results.push(
    await claim(c, "0468: a call with no score takes comments; read by the call's readers; keys can't disagree; writer is service-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000008${n}`;
      const [C, C2, MGR, REP, PEER, OUT, S, S2, SX, P2] = ["c1", "c2", "a1", "a2", "a3", "a4", "b1", "b2", "b3", "d1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0468 Co'), ('${C2}','Claim 0468 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${PEER}'),('${OUT}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active',null),
        ('${PEER}','${C}','Member','staff','active',null), ('${OUT}','${C2}','Member','staff','active',null)`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context) values
        ('${S}','${C}','${REP}','video'), ('${S2}','${C}','${REP}','video'), ('${SX}','${C2}','${OUT}','video')`);
      await c.query(`insert into pitch_scores (id, company_id, rep_id, session_id, recorded_at, rubric_version, qualifying, not_qualifying_reason) values ('${P2}','${C}','${REP}','${S2}', now(), 'v1', true, null)`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const sent = (await c.query(`select rss_insert_call_comment('${C}','${S}','${MGR}',42,'Good discovery','t','everyone','{}'::uuid[]) id`)).rows[0].id;
      const draft = (await c.query(`select rss_insert_call_comment('${C}','${S}','${MGR}',50,'Draft note','f','everyone','{}'::uuid[]) id`)).rows[0].id;
      const k = (await c.query(`select pitch_id, session_id from recording_comments where id = '${sent}'`)).rows[0];
      must(k.pitch_id === null && k.session_id === S, "a call comment wasn't keyed to the call alone");
      // A scored comment is stamped with its score's call.
      const scored = (await c.query(`insert into recording_comments (company_id, pitch_id, author_id, timestamp_s, body, sent_to_rep) values ('${C}','${P2}','${MGR}',5,'Scored','t') returning session_id`)).rows[0];
      must(scored.session_id === S2, "a scored comment wasn't stamped with its score's call");
      must(await refused(`insert into recording_comments (company_id, author_id, timestamp_s, body) values ('${C}','${MGR}',1,'nowhere')`), "a comment with neither a score nor a call was accepted");
      must(await refused(`insert into recording_comments (company_id, pitch_id, session_id, author_id, timestamp_s, body) values ('${C}','${P2}','${S}','${MGR}',1,'two calls')`), "a comment whose call isn't its score's call was accepted");
      must(await refused(`insert into recording_comments (company_id, session_id, author_id, timestamp_s, body) values ('${C}','${SX}','${MGR}',1,'other company')`), "a comment on another company's call was accepted");
      const reply = (await c.query(`select rss_insert_reply('${sent}', '${REP}', 'Thanks', '{}'::uuid[]) id`)).rows[0].id;
      const rr = (await c.query(`select pitch_id, session_id, parent_id from recording_comments where id = '${reply}'`)).rows[0];
      must(rr.pitch_id === null && rr.session_id === S && rr.parent_id === sent, "a reply on a call comment didn't copy its call");
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const sees = async (u, cid) => {
        await as(u);
        const n = (await c.query(`select count(*)::int n from recording_comments where id = '${cid}'`)).rows[0].n;
        await c.query(`reset role`);
        return n === 1;
      };
      must(await sees(REP, sent) && await sees(REP, reply), "the call's owner can't read a sent comment or its reply");
      must(!(await sees(REP, draft)), "the call's owner read an unsent comment");
      must(await sees(MGR, sent) && await sees(MGR, draft), "the manager can't read comments on the call");
      must(!(await sees(PEER, sent)) && !(await sees(OUT, sent)), "someone who can't open the call read its comment");
      await as(REP);
      must(await refused(`select rss_insert_call_comment('${C}','${S}','${REP}',1,'direct','t','everyone','{}'::uuid[])`), "a signed-in user ran the service-only call-comment writer");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — agent conditions, triggers and the category action (0469) ───────────────────────────────────────
  //
  // C-AI-18/19/20: the agents table's CHECK (rss_valid_agent) still takes every shape it took before, now also takes
  // conditions on any trigger, the contact and field triggers and the set-category action — and refuses a bad
  // condition, role, field, category or reason, and extra keys.
  results.push(
    await claim(c, "0469: agents take conditions, contact/field triggers and set-category; old shapes stay valid; bad shapes are refused", async () => {
      const C = "fe000000-0000-4000-8000-000000000901";
      const O = "fe000000-0000-4000-8000-000000000902";
      const R = "fe000000-0000-4000-8000-000000000903";
      // Replica: the company and owner needn't exist (foreign keys off); the CHECK still runs.
      await c.query(`set local session_replication_role = replica`);
      let n = 0;
      const put = async (trigger, actions) => {
        n += 1;
        await c.query("savepoint k");
        try {
          await c.query(`insert into agents (company_id, owner_id, name, trigger, actions) values ($1, $2, $3, $4::jsonb, $5::jsonb)`, [C, O, `Agent ${n}`, JSON.stringify(trigger), JSON.stringify(actions)]);
          await c.query("release savepoint k");
          return true;
        } catch {
          await c.query("rollback to savepoint k");
          return false;
        }
      };
      const brief = [{ kind: "brief" }];
      for (const t of [{ kind: "deal_stage", label: "Proposal" }, { kind: "deal_stage", status: "won" }, { kind: "close_date_near", days: 7 }, { kind: "deal_gone_quiet" }, { kind: "next_call_tomorrow" }, { kind: "call_linked" }]) {
        must(await put(t, brief), `an agent shape valid before 0469 was refused: ${JSON.stringify(t)}`);
      }
      must(await put({ kind: "deal_gone_quiet", when: { min_amount: 5000 } }, brief), "a condition on an exact-shape trigger was refused");
      must(await put({ kind: "deal_stage", status: "open", when: { reps: [R], min_amount: 0 } }, brief), "a reps + amount condition was refused");
      must(await put({ kind: "contact_added" }, brief) && await put({ kind: "contact_added", role: "champion" }, brief), "the contact trigger was refused");
      must(await put({ kind: "field_changed", field: "amount" }, brief) && await put({ kind: "field_changed", field: "close_date" }, brief), "the field trigger was refused");
      must(await put({ kind: "call_linked" }, [{ kind: "set_category", category: "commit", reason: "budget_approved" }]), "the set-category action was refused");
      for (const [t, why] of [
        [{ kind: "call_linked", when: {} }, "an empty condition"],
        [{ kind: "call_linked", when: { min_amount: -1 } }, "a negative minimum amount"],
        [{ kind: "call_linked", when: { min_amount: "5" } }, "a minimum amount as text"],
        [{ kind: "call_linked", when: 5 }, "a condition that isn't an object"],
        [{ kind: "call_linked", when: { reps: [] } }, "an empty rep list"],
        [{ kind: "call_linked", when: { reps: ["nope"] } }, "a rep that isn't an id"],
        [{ kind: "call_linked", when: { min_amount: 1, region: "EU" } }, "an unknown condition"],
        [{ kind: "deal_gone_quiet", days: 3 }, "an extra key on an exact-shape trigger"],
        [{ kind: "contact_added", role: "removed" }, "a contact role that isn't a role"],
        [{ kind: "contact_added", x: 1 }, "an extra key on the contact trigger"],
        [{ kind: "field_changed", field: "stage" }, "a field that isn't watched"],
        [{ kind: "field_changed" }, "a field trigger naming no field"],
      ]) must(!(await put(t, brief)), `${why} was accepted`);
      for (const [a, why] of [
        [{ kind: "set_category", category: "upside", reason: "other" }, "a category off the list"],
        [{ kind: "set_category", category: "commit", reason: "gut_feel" }, "a reason off the list"],
        [{ kind: "set_category", category: "commit", reason: "other", label: "x" }, "an extra key on set-category"],
        [{ kind: "set_category", category: "commit" }, "set-category with no reason"],
      ]) must(!(await put({ kind: "call_linked" }, [a])), `${why} was accepted`);
      await c.query(`set local session_replication_role = origin`);
    })
  );

  // ── CLAIM — AI fields on deals (0470) ───────────────────────────────────────────────────────────────────────
  //
  // C-AI-09: only a manager sets the company's fields, and only in shape; a person writes a value only for a field on
  // the list now, in its type, on a deal they can see; the AI's answer is service-only; values are append-only; an
  // erasure rename blanks text values and cites but keeps a yes/no; a person's look-alike rename blanks nothing.
  results.push(
    await claim(c, "0470: AI fields — manager-set list in shape; typed values on visible deals only; AI answers service-only; append-only; erasure blanks the words", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000009${n}`;
      const [C, C2, MGR, REP, PEER, OUT, P, S] = ["c1", "c2", "a1", "a2", "a3", "a4", "d1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0470 Co'), ('${C2}','Claim 0470 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${PEER}'),('${OUT}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active','${MGR}'),
        ('${PEER}','${C}','Member','staff','active',null), ('${OUT}','${C2}','Member','staff','active',null)`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${REP}','${REP}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const FIELDS = [
        { id: "budget", name: "Budget", question: "Has budget been confirmed?", type: "yes_no" },
        { id: "size", name: "Size", question: "How big is the team?", type: "choice", options: ["Small", "Large"] },
        { id: "pain", name: "Pain", question: "What hurts?", type: "text" },
      ];
      const set = (u, fields) => `insert into deal_ai_field_sets (company_id, fields, actor_id) values ('${C}', '${JSON.stringify(fields).replace(/'/g, "''")}'::jsonb, '${u}')`;
      await as(REP);
      must(await refused(set(REP, FIELDS)), "a rep set the company's AI fields");
      await as(MGR);
      for (const [bad, why] of [
        [[...FIELDS, FIELDS[0]], "two fields with one id"],
        [[{ ...FIELDS[1], options: undefined }], "a choice with no choices"],
        [[{ ...FIELDS[0], options: ["a", "b"] }], "choices on a yes/no"],
        [[{ ...FIELDS[1], options: ["A", "a"] }], "a choice listed twice"],
        [[{ ...FIELDS[0], id: "Bad Id" }], "an id that isn't a slug"],
        [[{ ...FIELDS[0], color: "red" }], "an unknown key"],
        [[{ ...FIELDS[0], type: "money" }], "an unknown type"],
        [Array.from({ length: 11 }, (_, i) => ({ ...FIELDS[0], id: `f${i}` })), "eleven fields"],
      ]) must(await refused(set(MGR, bad)), `a field list with ${why} was accepted`);
      must(!(await refused(set(MGR, FIELDS))), "a manager couldn't set the company's AI fields");
      const put = (u, field, type, action, value) => `insert into deal_ai_field_values (company_id, prospect_id, field_id, field_type, action, value, actor_id) values ('${C}','${P}','${field}','${type}','${action}',${value === null ? "null" : `'${JSON.stringify(value)}'::jsonb`},'${u}')`;
      await as(REP);
      must(!(await refused(put(REP, "budget", "yes_no", "write", { yes: true }))), "the deal's rep couldn't set a value");
      must(await refused(put(REP, "budget", "text", "write", { text: "yes" })), "a value of another type than the field has now was accepted");
      must(await refused(put(REP, "gone", "text", "write", { text: "x" })), "a value for a field not on the list was accepted");
      must(await refused(put(REP, "budget", "yes_no", "write", { yes: "maybe" })), "a yes/no that isn't a boolean was accepted");
      must(await refused(put(REP, "size", "choice", "write", { choice: "Small", extra: 1 })), "a value with an extra key was accepted");
      must(await refused(put(REP, "pain", "text", "ai_suggest", { text: "x" })), "a signed-in user wrote the AI's answer");
      must(!(await refused(put(REP, "budget", "yes_no", "validate", null))), "the deal's rep couldn't validate");
      await c.query(`update deal_ai_field_values set value = '{"yes": false}' where prospect_id = '${P}'`);
      await c.query(`reset role`);
      const kept = (await c.query(`select value from deal_ai_field_values where prospect_id = '${P}' and action = 'write'`)).rows[0];
      must(kept?.value?.yes === true, "a value was updated in place");
      const seen = async (u) => { await as(u); const n = (await c.query(`select count(*)::int n from deal_ai_field_values where prospect_id = '${P}'`)).rows[0].n; await c.query(`reset role`); return n; };
      must((await seen(REP)) === 2 && (await seen(MGR)) === 2, "the rep or their manager can't read the deal's values");
      must((await seen(PEER)) === 0 && (await seen(OUT)) === 0, "someone who can't see the deal read its values");
      await as(PEER);
      must(await refused(put(PEER, "budget", "yes_no", "write", { yes: false })), "someone who can't see the deal wrote a value");
      await c.query(`reset role`);
      // Erasure: the AI's text answer with cites, as the route writes it (service role).
      await c.query(`insert into deal_ai_field_values (company_id, prospect_id, field_id, field_type, action, value, cites, actor_id) values
        ('${C}','${P}','pain','text','ai_suggest','{"text":"Betty says the old tool loses orders"}','[{"sessionId":"${S}","seq":3}]','${REP}')`);
      await c.query(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','name','{"text":"(erased on request)"}','${REP}')`);
      const before = (await c.query(`select value, cites from deal_ai_field_values where field_id = 'pain' and prospect_id = '${P}'`)).rows[0];
      must(before.value.text.startsWith("Betty") && before.cites.length === 1, "a person's look-alike rename blanked an answer");
      await c.query(`select set_config('rss.erasure', 'on', true)`);
      await c.query(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values ('${P}','${C}','name','{"text":"(erased on request)"}','${REP}')`);
      await c.query(`select set_config('rss.erasure', '', true)`);
      const after = (await c.query(`select value, cites from deal_ai_field_values where field_id = 'pain' and prospect_id = '${P}'`)).rows[0];
      must(after.value.text === "[erased]" && after.cites.length === 0, `erasure didn't blank the text answer and its cites: ${JSON.stringify(after)}`);
      const yes = (await c.query(`select value from deal_ai_field_values where field_id = 'budget' and action = 'write' and prospect_id = '${P}'`)).rows[0];
      must(yes.value.yes === true, "erasure blanked a yes/no, which isn't the customer's words");
    })
  );

  // ── CLAIM — the "fill AI fields" agent action (0471) ────────────────────────────────────────────────────────
  results.push(
    await claim(c, "0471: agents take a fields action; 0469's shapes stay valid; an unknown action is still refused", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "call_linked" }, [{ kind: "fields" }]), "the fields action was refused");
      must(await ok({ kind: "contact_added", when: { min_amount: 5 } }, [{ kind: "fields" }, { kind: "set_category", category: "commit", reason: "other" }]), "a 0469 shape with the fields action was refused");
      must(await ok({ kind: "deal_stage", label: "Proposal" }, [{ kind: "brief" }]), "a shape valid before 0471 was refused");
      must(!(await ok({ kind: "call_linked" }, [{ kind: "fill_everything" }])), "an unknown action was accepted");
    })
  );

  // ── CLAIM — the "a call ends with an outcome" agent trigger (0472) ───────────────────────────────────────────
  results.push(
    await claim(c, "0472: a call-outcome trigger takes 1-20 distinct known outcomes; earlier shapes stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "call_outcome", outcomes: ["meeting_booked", "sold"] }, [{ kind: "brief" }]), "a dial and a recorded outcome were refused");
      must(await ok({ kind: "call_outcome", outcomes: ["referral"], when: { min_amount: 1 } }, [{ kind: "fields" }]), "a condition on the trigger was refused");
      must(!(await ok({ kind: "call_outcome", outcomes: [] }, [{ kind: "brief" }])), "no outcomes was accepted");
      must(!(await ok({ kind: "call_outcome", outcomes: ["sold", "sold"] }, [{ kind: "brief" }])), "a repeated outcome was accepted");
      must(!(await ok({ kind: "call_outcome", outcomes: ["won"] }, [{ kind: "brief" }])), "an unknown outcome was accepted");
      must(!(await ok({ kind: "call_outcome", outcomes: "sold" }, [{ kind: "brief" }])), "a non-array was accepted");
      must(!(await ok({ kind: "call_outcome", outcomes: ["sold"], extra: 1 }, [{ kind: "brief" }])), "an extra key was accepted");
      must(await ok({ kind: "call_linked" }, [{ kind: "fields" }]), "a 0471 shape was refused");
    })
  );

  // ── CLAIM — the "a deal turns at risk" agent trigger (0608) ──────────────────────────────────────────────────
  results.push(
    await claim(c, "0608: a deal-at-risk trigger is nothing but its kind (and conditions); earlier shapes stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "deal_at_risk" }, [{ kind: "brief" }, { kind: "notify", to: "rep" }, { kind: "todo", title: "Work on the warnings", due_days: 1 }]), "an at-risk agent was refused");
      must(await ok({ kind: "deal_at_risk", when: { min_amount: 500 } }, [{ kind: "brief" }]), "a condition on the trigger was refused");
      must(!(await ok({ kind: "deal_at_risk", level: "watch" }, [{ kind: "brief" }])), "an extra key was accepted");
      must((await ok({ kind: "deal_at_risk" }, [])) === false, "no actions was accepted (or answered null)");
      must(await ok({ kind: "collateral_opened" }, [{ kind: "brief" }]), "a 0606 shape was refused");
      must(await ok({ kind: "deal_gone_quiet" }, [{ kind: "notify", to: "rep" }]), "a 0389 shape was refused");
    })
  );

  // ── CLAIM — the "the buyer opens collateral" agent trigger (0606) ──────────────────────────────────────────
  results.push(
    await claim(c, "0606: a collateral-opened trigger is nothing but its kind (and conditions); earlier shapes stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "collateral_opened" }, [{ kind: "notify", to: "rep" }, { kind: "todo", title: "Follow up on the deck", due_days: 0 }]), "a follow-up agent was refused");
      must(await ok({ kind: "collateral_opened", when: { min_amount: 500 } }, [{ kind: "brief" }]), "a condition on the trigger was refused");
      must(!(await ok({ kind: "collateral_opened", link: "x" }, [{ kind: "brief" }])), "an extra key was accepted");
      must((await ok({ kind: "collateral_opened" }, [])) === false, "no actions was accepted (or answered null)");
      must(await ok({ kind: "deal_created" }, [{ kind: "brief" }]), "a 0486 shape was refused");
      must(await ok({ kind: "comment_tagged", tag: "supportticket" }, [{ kind: "webhook" }]), "a 0505 shape was refused");
    })
  );

  // ── CLAIM — the "a new deal is added" agent trigger (0486) ──────────────────────────────────────────────────
  results.push(
    await claim(c, "0486: a deal-created trigger is nothing but its kind (and conditions); earlier shapes stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "deal_created" }, [{ kind: "notify", to: "rep" }, { kind: "todo", title: "Call the new lead", due_days: 1 }]), "a new-lead agent was refused");
      must(await ok({ kind: "deal_created", when: { min_amount: 500 } }, [{ kind: "brief" }]), "a condition on the trigger was refused");
      must(!(await ok({ kind: "deal_created", days: 1 }, [{ kind: "brief" }])), "an extra key was accepted");
      must(await ok({ kind: "call_outcome", outcomes: ["sold"] }, [{ kind: "brief" }]), "a 0472 shape was refused");
      must(await ok({ kind: "call_linked" }, [{ kind: "fields" }]), "a 0471 shape was refused");
    })
  );

  // ── CLAIM — the "a comment uses a #tag" agent trigger (0505) ──────────────────────────────────────────────
  results.push(
    await claim(c, "0505: a comment-tag trigger carries one lower-case tag of a-z, 0-9, _ or -; earlier shapes stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "comment_tagged", tag: "supportticket" }, [{ kind: "webhook" }]), "a support-ticket agent was refused");
      must(await ok({ kind: "comment_tagged", tag: "follow_up-2", when: { min_amount: 1 } }, [{ kind: "todo", title: "Follow up" }]), "a tag with digits, _ and - and a condition was refused");
      must(!(await ok({ kind: "comment_tagged" }, [{ kind: "webhook" }])), "no tag was accepted");
      must(!(await ok({ kind: "comment_tagged", tag: "" }, [{ kind: "webhook" }])), "an empty tag was accepted");
      must(!(await ok({ kind: "comment_tagged", tag: "#ticket" }, [{ kind: "webhook" }])), "a tag with its # was accepted");
      must(!(await ok({ kind: "comment_tagged", tag: "Ticket" }, [{ kind: "webhook" }])), "an upper-case tag was accepted");
      must(!(await ok({ kind: "comment_tagged", tag: "x".repeat(41) }, [{ kind: "webhook" }])), "a 41-character tag was accepted");
      must(!(await ok({ kind: "comment_tagged", tag: 5 }, [{ kind: "webhook" }])), "a number tag was accepted");
      must(!(await ok({ kind: "comment_tagged", tag: "ticket", extra: 1 }, [{ kind: "webhook" }])), "an extra key was accepted");
      must(await ok({ kind: "deal_created" }, [{ kind: "brief" }]), "a 0486 shape was refused");
      must(await ok({ kind: "call_outcome", outcomes: ["sold"] }, [{ kind: "brief" }]), "a 0472 shape was refused");
    })
  );

  // ── CLAIM — the "a deal field changes" trigger on a company field (0550) ────────────────────────────────────────
  results.push(
    await claim(c, "0550: a field trigger names amount or close date alone, or a company field by its id with field custom; earlier shapes stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      must(await ok({ kind: "field_changed", field: "amount" }, [{ kind: "brief" }]), "an amount trigger was refused");
      must(await ok({ kind: "field_changed", field: "close_date", when: { min_amount: 1 } }, [{ kind: "brief" }]), "a close-date trigger with a condition was refused");
      must(await ok({ kind: "field_changed", field: "custom", field_id: "budget-ab12cd" }, [{ kind: "notify", to: "rep" }]), "a company field trigger was refused");
      must((await ok({ kind: "field_changed", field: "custom" }, [{ kind: "brief" }])) === false, "a company field with no id was accepted");
      must((await ok({ kind: "field_changed", field: "amount", field_id: "budget-ab12cd" }, [{ kind: "brief" }])) === false, "an id on the amount trigger was accepted");
      must((await ok({ kind: "field_changed", field: "custom", field_id: "Budget" }, [{ kind: "brief" }])) === false, "an id outside the field-id pattern was accepted");
      must((await ok({ kind: "field_changed", field: "custom", field_id: 5 }, [{ kind: "brief" }])) === false, "a number id was accepted");
      must((await ok({ kind: "field_changed", field: "custom", field_id: "budget", extra: 1 }, [{ kind: "brief" }])) === false, "an extra key was accepted");
      must((await ok({ kind: "field_changed", field: "stage" }, [{ kind: "brief" }])) === false, "an unknown field was accepted");
      must(await ok({ kind: "comment_tagged", tag: "ticket" }, [{ kind: "on_demand", agent_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]), "a 0505 and 0507 shape was refused");
    })
  );

  // ── CLAIM — the agents check answers false, never null (0551) ─────────────────────────────────────────────────
  results.push(
    await claim(c, "0551: a shape the agents check refuses is false, not null (a CHECK lets null through)", async () => {
      const v = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      for (const [t, why] of [
        [{ kind: "field_changed", field: "custom" }, "a company field with no id"],
        [{ kind: "comment_tagged" }, "a comment-tag trigger with no tag"],
        [{ kind: "call_outcome" }, "a call-outcome trigger with no outcomes"],
        [{ kind: "deal_stage" }, "a stage trigger with no stage"],
        [{}, "a trigger with no kind"],
      ]) {
        const got = await v(t, [{ kind: "brief" }]);
        must(got === false, `${why} gave ${got}, not false`);
      }
      must((await v({ kind: "deal_created" }, [{ kind: "brief" }])) === true, "a valid agent was refused");
      // The constraint itself refuses the row: a null would have let it in.
      const who = (await c.query(`select id, company_id from profiles where company_id is not null limit 1`)).rows[0];
      if (who) {
        await c.query("savepoint s0551");
        let refused = false;
        try {
          await c.query(`insert into agents (company_id, owner_id, name, trigger, actions) values ($1, $2, 'x', '{"kind":"comment_tagged"}'::jsonb, '[{"kind":"brief"}]'::jsonb)`, [who.company_id, who.id]);
        } catch (e) {
          refused = /agents_valid/.test(String(e.message));
        }
        await c.query("rollback to savepoint s0551");
        must(refused, "the agents table stored a trigger with no tag");
      }
    })
  );

  // ── CLAIM — account activity with a session id, pageable (0563) ────────────────────────────────────────────────
  results.push(
    await claim(c, "0563: rss_account_activity_calls runs as the caller, returns each call once with its session id, and anon cannot run it", async () => {
      const fn = (await c.query(`select p.prosecdef, pg_get_function_result(p.oid) as result from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'rss_account_activity_calls'`)).rows;
      must(fn.length === 1, "rss_account_activity_calls is missing or overloaded");
      must(fn[0].prosecdef === false, "rss_account_activity_calls must be security invoker (RLS decides which calls count)");
      must(/session_id uuid/.test(fn[0].result), `no session_id to page on: ${fn[0].result}`);
      const anon = (await c.query(`select has_function_privilege('anon', 'public.rss_account_activity_calls(uuid[])', 'execute') as ok`)).rows[0].ok;
      must(anon === false, "anon can run rss_account_activity_calls");
      // The reader pages on (account_id, session_id): a call links to one deal only (0303), so the account's call comes back once.
      const id = (n) => `fa000000-0000-4000-8000-0000000563${n}`;
      const [C, U, A, P1, P2, S1] = ["c1", "a1", "e1", "d1", "d2", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0563 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P1}','${C}','${U}','${U}'), ('${P2}','${C}','${U}','${U}')`);
      await c.query(`insert into remote_prospect_events (prospect_id, company_id, kind, value, actor_id) values
        ('${P1}','${C}','account','{"account_id":"${A}"}','${U}'), ('${P2}','${C}','account','{"account_id":"${A}"}','${U}')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${U}','phone', now() - interval '1 day')`);
      await c.query(`insert into coaching_transcript_segments (session_id, speaker, text, seq, spoken_at, version) values ('${S1}','customer','hello',1, now() - interval '1 day',1)`);
      await c.query(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P1}','${S1}','${C}','${U}')`);
      await c.query("savepoint twice");
      let twice = false;
      try {
        await c.query(`insert into remote_prospect_calls (prospect_id, session_id, company_id, linked_by) values ('${P2}','${S1}','${C}','${U}')`);
        twice = true;
      } catch {
        await c.query("rollback to savepoint twice");
      }
      must(!twice, "a call linked to a second deal: (account_id, session_id) would no longer be unique and paging would repeat rows");
      await c.query(`set local session_replication_role = origin`);
      const rows = (await c.query(`select account_id, session_id from rss_account_activity_calls(array['${A}']::uuid[])`)).rows;
      must(rows.length === 1 && rows[0].session_id === S1 && rows[0].account_id === A, `the account's one call came back ${rows.length} times`);
    })
  );

  // ── CLAIM — when a draft tracker went live (0562) ─────────────────────────────────────────────────────────────
  results.push(
    await claim(c, "0562: putting a draft live sets live_at once from the database clock; it cannot be backdated or changed after", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000562${n}`;
      const [C, U, T, L] = ["c1", "a1", "b1", "b2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0562 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`insert into keyword_trackers (id, company_id, created_by, name, phrases, draft) values ('${T}','${C}','${U}','Draft one','{bundle}',true), ('${L}','${C}','${U}','Live one','{price}',false)`);
      await c.query(`update keyword_trackers set live_at = '2020-01-01' where id = '${T}'`);
      must((await c.query(`select live_at from keyword_trackers where id = '${T}'`)).rows[0].live_at === null, "a draft's live_at was set by hand");
      await c.query(`update keyword_trackers set draft = false, live_at = '2020-01-01' where id = '${T}'`);
      const went = (await c.query(`select live_at, live_at >= now() - interval '1 minute' as fresh from keyword_trackers where id = '${T}'`)).rows[0];
      must(went.live_at !== null && went.fresh === true, `going live did not stamp the database clock: ${JSON.stringify(went)}`);
      await c.query(`update keyword_trackers set live_at = '2020-01-01' where id = '${T}'`);
      must((await c.query(`select live_at >= now() - interval '1 minute' as fresh from keyword_trackers where id = '${T}'`)).rows[0].fresh === true, "live_at changed after it was set");
      await c.query(`update keyword_trackers set live_at = now() where id = '${L}'`);
      must((await c.query(`select live_at from keyword_trackers where id = '${L}'`)).rows[0].live_at === null, "a tracker created live got a live_at");
      const inView = (await c.query(`select live_at from keyword_trackers_live where id = '${T}'`)).rows;
      must(inView.length === 1 && inView[0].live_at !== null, "keyword_trackers_live does not carry live_at");
    })
  );

  // ── CLAIM — smart-tracker read outcomes (0561) ────────────────────────────────────────────────────────────────
  results.push(
    await claim(c, "0561: smart_tracker_scans rows stay as written, a rep reads their own calls' rows and not a peer's, and a client cannot write one", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000561${n}`;
      const [C, R1, R2, S1, S2] = ["c1", "a1", "a2", "d1", "d2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0561 Co')`);
      for (const u of [R1, R2]) {
        await c.query(`insert into auth.users (id) values ('${u}')`);
        await c.query(`insert into profiles (id, company_id, role, status) values ('${u}','${C}','Member','active')`);
      }
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${S1}','${C}','${R1}','phone','2026-12-01T10:00:00Z'), ('${S2}','${C}','${R2}','phone','2026-12-01T11:00:00Z')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`insert into smart_tracker_scans (company_id, session_id, rep_id, ok) values ('${C}','${S1}','${R1}',false), ('${C}','${S2}','${R2}',true)`);
      await c.query(`update smart_tracker_scans set ok = true where session_id = '${S1}'`);
      await c.query(`delete from smart_tracker_scans where session_id = '${S1}'`);
      const kept = (await c.query(`select ok from smart_tracker_scans where session_id = '${S1}'`)).rows;
      must(kept.length === 1 && kept[0].ok === false, `a row changed after it was written: ${JSON.stringify(kept)}`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [R1, JSON.stringify({ sub: R1, role: "authenticated", aal: "aal2" })]);
      const seen = (await c.query(`select session_id from smart_tracker_scans where company_id = '${C}'`)).rows.map((r) => r.session_id);
      must(JSON.stringify(seen) === JSON.stringify([S1]), `a rep read: ${JSON.stringify(seen)}`);
      await c.query("savepoint s0561");
      let refused = false;
      try {
        await c.query(`insert into smart_tracker_scans (company_id, session_id, rep_id, ok) values ('${C}','${S1}','${R1}',true)`);
      } catch {
        refused = true;
      }
      await c.query("rollback to savepoint s0561");
      must(refused, "a client wrote a read outcome");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — which calls have a transcript (0560) ───────────────────────────────────────────────────────────────
  results.push(
    await claim(c, "0560: rss_calls_with_transcript returns the calls with a current line, leaves out calls with none, and answers nothing past 1000 ids", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000560${n}`;
      const [C, U, S1, S2, S3] = ["c1", "a1", "d1", "d2", "d3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0560 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      for (const s of [S1, S2, S3]) await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ('${s}','${C}','${U}','phone','2026-12-01T10:00:00Z')`);
      await c.query(`insert into coaching_transcript_segments (session_id, speaker, text, seq, version) values ('${S1}','customer','hello',1,1)`);
      await c.query(`set local session_replication_role = origin`);
      const got = (await c.query(`select array_agg(x order by x) v from public.rss_calls_with_transcript($1::uuid[]) x`, [[S1, S2, S3]])).rows[0].v ?? [];
      must(JSON.stringify(got) === JSON.stringify([S1]), `calls with a transcript: ${JSON.stringify(got)}`);
      const big = Array.from({ length: 1001 }, () => S1);
      const none = (await c.query(`select count(*) n from public.rss_calls_with_transcript($1::uuid[])`, [big])).rows[0].n;
      must(Number(none) === 0, `a list past 1000 ids returned ${none}`);
    })
  );

  // ── CLAIM — a forecast keeps the true count of deals behind it (0559) ──────────────────────────────────────────
  results.push(
    await claim(c, "0559: deals_total may exceed the 500 listed deals but never fall below the list or below zero; null is kept", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000559${n}`;
      const [C, U] = ["c1", "a1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0559 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      const two = JSON.stringify([{ id: "d1", amount: 1 }, { id: "d2", amount: 2 }]);
      const sub = (total) => c.query(`insert into forecast_submissions (company_id, user_id, period, category, amount, deals, deals_total) values ('${C}','${U}','2026-Q4','commit',1,$1::jsonb,$2)`, [two, total]);
      await sub(612);
      await sub(2);
      await sub(null); // written before 0559
      for (const bad of [1, -1]) {
        await c.query("savepoint s0559");
        let refused = false;
        try {
          await sub(bad);
        } catch (e) {
          refused = /forecast_submissions_deals_total_check/.test(String(e.message));
        }
        await c.query("rollback to savepoint s0559");
        must(refused, `a total of ${bad} under a list of 2 was stored`);
      }
      await c.query(`set local session_replication_role = origin`);
      const n = Number((await c.query(`select count(*) n from forecast_submissions where company_id = '${C}'`)).rows[0].n);
      must(n === 3, `expected the 3 kept submissions, found ${n}`);
    })
  );

  // ── CLAIM — an agent's condition stages by their names today (0558) ─────────────────────────────────────────────
  results.push(
    await claim(c, "0558: when_stages_now names each condition stage as it is called today, in order; a gone stage keeps its saved name; no condition is null", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000558${n}`;
      const [C, U, A1, A2] = ["c1", "a1", "d1", "d2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0558 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      const list = (stages, at) => c.query(`insert into deal_stage_lists (company_id, stages, actor_id, created_at) values ('${C}', $1::jsonb, '${U}', $2)`, [JSON.stringify(stages), at]);
      await list([{ id: "s1", name: "Demo", kind: "open" }, { id: "s2", name: "Proposal", kind: "open" }], "2026-12-01T00:00:00Z");
      const agent = (aid, when) => c.query(`insert into agents (id, company_id, owner_id, name, trigger, actions, created_at) values ('${aid}','${C}','${U}','A',$1::jsonb,'[{"kind":"brief"}]'::jsonb,'2026-12-02T00:00:00Z')`, [JSON.stringify({ kind: "call_linked", ...(when ? { when } : {}) })]);
      await agent(A1, { stages: ["Proposal", "Demo", "Gone"] });
      await agent(A2, null);
      await list([{ id: "s1", name: "Product Demo", kind: "open" }, { id: "s2", name: "Proposal", kind: "open" }], "2026-12-10T00:00:00Z"); // Demo renamed
      await c.query(`set local session_replication_role = origin`);
      const now = async (aid) => (await c.query(`select public.when_stages_now(a) v from agents a where a.id = '${aid}'`)).rows[0].v;
      const v1 = await now(A1);
      must(JSON.stringify(v1) === JSON.stringify(["Proposal", "Product Demo", "Gone"]), `stages today: ${JSON.stringify(v1)}`);
      must((await now(A2)) === null, "an agent without a stage condition gave a list");
    })
  );

  // ── CLAIM — one assigned practice is graded once (0557) ────────────────────────────────────────────────────────
  results.push(
    await claim(c, "0557: a second attempt with the same practice fingerprint on one assignment is refused; no fingerprint, another practice or another assignment is kept", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000557${n}`;
      const [C, U, A1, A2] = ["c1", "a1", "d1", "d2"].map(id);
      const sha = (ch) => ch.repeat(64);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0557 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      // Two scenarios: an open assignment is once per scenario and rep (training_assignments_once).
      for (const [a, sc] of [[A1, "e1"], [A2, "e2"]]) await c.query(`insert into training_assignments (id, company_id, scenario_id, rep_id, assigned_by, due_at) values ('${a}','${C}','${id(sc)}','${U}','${U}', now())`);
      const att = (a, s) => c.query(`insert into training_attempts (company_id, assignment_id, rep_id, score, applied, transcript_sha) values ('${C}','${a}','${U}',70,true,${s ? `'${s}'` : "null"})`);
      await att(A1, sha("a"));
      await att(A1, sha("b")); // another practice
      await att(A2, sha("a")); // another assignment
      await att(A1, null); // recorded before 0557
      await att(A1, null);
      for (const [s, want] of [[sha("a"), /training_attempts_once/], ["not-a-hash", /training_attempts_transcript_sha/]]) {
        await c.query("savepoint s0557");
        let refused = false;
        try {
          await att(A1, s);
        } catch (e) {
          refused = want.test(String(e.message));
        }
        await c.query("rollback to savepoint s0557");
        must(refused, `the attempt with ${s.slice(0, 10)} was stored`);
      }
      await c.query(`set local session_replication_role = origin`);
      const n = Number((await c.query(`select count(*) n from training_attempts where company_id = '${C}'`)).rows[0].n);
      must(n === 5, `expected the 5 kept attempts, found ${n}`);
    })
  );

  // ── CLAIM — a step of a flow is finished once (0556) ───────────────────────────────────────────────────────────
  results.push(
    await claim(c, "0556: a second done, skip, booked or opted-out at the same step of one enrolment is refused; pauses and other steps are not", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000556${n}`;
      const [C, U, P, EN, CT, FL, EN2, CT2] = ["c1", "a1", "b1", "d1", "e1", "f1", "d2", "e2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0556 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      for (const [en, ct] of [[EN, CT], [EN2, CT2]]) {
        await c.query(`insert into engage_enrolments (id, company_id, flow_id, prospect_id, contact_id, rep_id, created_by) values ('${en}','${C}','${FL}','${P}','${ct}','${U}','${U}')`);
      }
      const act = (en, i, action) => c.query(`insert into engage_activities (company_id, enrolment_id, step_index, action, actor_id) values ('${C}','${en}',${i},'${action}','${U}')`);
      await act(EN, 0, "complete_step");
      await act(EN, 0, "pause"); // repeatable actions at the same step are kept
      await act(EN, 0, "pause");
      await act(EN, 1, "skip_step"); // the next step is its own
      await act(EN2, 0, "complete_step"); // another enrolment's step 0 is its own
      for (const action of ["complete_step", "skip_step", "meeting_booked", "opted_out"]) {
        await c.query("savepoint s0556");
        let refused = false;
        try {
          await act(EN, 0, action);
        } catch (e) {
          refused = /engage_activities_step_once/.test(String(e.message));
        }
        await c.query("rollback to savepoint s0556");
        must(refused, `a second ${action} at step 0 was stored`);
      }
      await c.query(`set local session_replication_role = origin`);
      const n = Number((await c.query(`select count(*) n from engage_activities where company_id = '${C}'`)).rows[0].n);
      must(n === 5, `expected the 5 first rows, found ${n}`);
    })
  );

  // ── CLAIM — the board's AI field events are the ones the replay still needs (0566) ─────────────────────────────────
  results.push(
    await claim(c, "0566: deal_ai_field_values_live keeps, per deal, field and type, only the last write, its first validate and the last AI answer after the last clear", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000566${n}`;
      const [C, U, P] = ["c1", "a1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0566 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into remote_prospects (id, company_id, rep_id, created_by) values ('${P}','${C}','${U}','${U}')`);
      const row = async (name, field, type, action, value) =>
        [name, (await c.query(`insert into deal_ai_field_values (company_id, prospect_id, field_id, field_type, action, value, cites, actor_id) values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) returning id`, [C, P, field, type, action, value === null ? null : JSON.stringify(value), action === "ai_suggest" ? "[]" : null, U])).rows[0].id];
      const rows = [
        await row("a1", "budget", "text", "ai_suggest", { text: "a" }),
        await row("w1", "budget", "text", "write", { text: "b" }),
        await row("v1", "budget", "text", "validate", null),
        await row("c1", "budget", "text", "clear", null),
        await row("a2", "budget", "text", "ai_suggest", { text: "c" }),
        await row("w2", "budget", "text", "write", { text: "d" }),
        await row("a3", "budget", "text", "ai_suggest", { text: "e" }),
        await row("v2", "budget", "text", "validate", null),
        await row("v3", "budget", "text", "validate", null),
        await row("d1", "decided", "yes_no", "write", { yes: true }),
        await row("dc", "decided", "yes_no", "clear", null),
        await row("dc2", "decided", "yes_no", "clear", null),
        await row("n1", "budget", "number", "write", { number: 4 }),
        // An AI answer then a clear: the answer is gone, so nothing is kept for this field.
        await row("pa", "pain", "text", "ai_suggest", { text: "slow" }),
        await row("pw", "pain", "text", "write", { text: "slow site" }),
        await row("pc", "pain", "text", "clear", null),
      ];
      await c.query(`set local session_replication_role = origin`);
      const name = new Map(rows.map(([n, i]) => [String(i), n]));
      const kept = (await c.query(`select id from deal_ai_field_values_live where company_id = '${C}' order by id`)).rows.map((r) => name.get(String(r.id)));
      const want = ["w2", "a3", "v2", "n1"];
      must(JSON.stringify(kept) === JSON.stringify(want), `kept ${kept.join(", ")}; expected ${want.join(", ")}`);
    })
  );

  // ── CLAIM — the running enrolments are the ones the replay calls running (0555) ─────────────────────────────────────
  results.push(
    await claim(c, "0555: engage_enrolments_open holds an enrolment until a reply, meeting, opt-out or removal, or every step done; paused stays", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000555${n}`;
      const [C, U, P, FL] = ["c1", "a1", "b1", "f1"].map(id);
      const EN = { fresh: id("d1"), oneDone: id("d2"), allDone: id("d3"), dup: id("d4"), replied: id("d5"), removed: id("d6"), paused: id("d7"), booked: id("d8"), optedOut: id("d9") };
      const step = (t) => ({ kind: "task", title: t, delay: { amount: 0, unit: "business_days" } });
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0555 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into engage_flows (id, company_id, owner_id, name, steps) values ('${FL}','${C}','${U}','Two steps',$1::jsonb)`, [JSON.stringify([step("One"), step("Two")])]);
      // One person each: an enrolment is once per flow, deal and person (engage_enrolments_once).
      for (const [k, en] of Object.values(EN).entries()) {
        await c.query(`insert into engage_enrolments (id, company_id, flow_id, prospect_id, contact_id, rep_id, created_by) values ('${en}','${C}','${FL}','${P}','${id("e" + (k + 1))}','${U}','${U}')`);
      }
      const act = (en, i, action) => c.query(`insert into engage_activities (company_id, enrolment_id, step_index, action, actor_id) values ('${C}','${en}',${i},'${action}','${U}')`);
      await act(EN.oneDone, 0, "complete_step");
      await act(EN.allDone, 0, "complete_step");
      await act(EN.allDone, 1, "skip_step");
      await act(EN.dup, 0, "complete_step"); // a double click is refused by 0556; a pause at the same step still counts once
      await act(EN.dup, 0, "pause");
      await act(EN.dup, 0, "resume");
      await act(EN.replied, 0, "replied");
      await act(EN.removed, 0, "remove");
      await act(EN.paused, 0, "pause");
      await act(EN.booked, 0, "meeting_booked");
      await act(EN.optedOut, 0, "opted_out");
      await c.query(`set local session_replication_role = origin`);
      const open = new Set((await c.query(`select id from engage_enrolments_open where company_id = '${C}'`)).rows.map((r) => r.id));
      const want = [EN.fresh, EN.oneDone, EN.dup, EN.paused];
      const name = (x) => Object.entries(EN).find(([, v]) => v === x)?.[0];
      must(want.every((x) => open.has(x)) && open.size === want.length, `running: ${[...open].map(name).join(", ")}; expected ${want.map(name).join(", ")}`);
    })
  );

  // ── CLAIM — a done email step keeps its template; nothing else may carry one (0553) ───────────────────────────────
  results.push(
    await claim(c, "0553: engage_activities.template_id is kept on a done step and refused on any other action", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000553${n}`;
      const [C, U, P, EN, CT, FL, T] = ["c1", "a1", "b1", "d1", "e1", "f1", "aa"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0553 Co')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','CEO','active')`);
      await c.query(`insert into engage_enrolments (id, company_id, flow_id, prospect_id, contact_id, rep_id, created_by) values ('${EN}','${C}','${FL}','${P}','${CT}','${U}','${U}')`);
      await c.query(`insert into engage_activities (company_id, enrolment_id, step_index, action, actor_id, template_id) values ('${C}','${EN}',0,'complete_step','${U}','${T}')`);
      await c.query(`insert into engage_activities (company_id, enrolment_id, step_index, action, actor_id) values ('${C}','${EN}',1,'replied','${U}')`);
      await c.query(`set local session_replication_role = origin`);
      const kept = (await c.query(`select template_id from engage_activities where enrolment_id = '${EN}' and action = 'complete_step'`)).rows[0];
      must(kept && kept.template_id === T, `the template wasn't kept: ${JSON.stringify(kept)}`);
      for (const action of ["replied", "skip_step", "meeting_booked"]) {
        await c.query("savepoint s0553");
        let refused = false;
        try {
          await c.query(`insert into engage_activities (company_id, enrolment_id, step_index, action, actor_id, template_id) values ('${C}','${EN}',2,'${action}','${U}','${T}')`);
        } catch (e) {
          refused = /engage_activities_template/.test(String(e.message));
        }
        await c.query("rollback to savepoint s0553");
        must(refused, `a ${action} carrying a template was stored`);
      }
    })
  );

  // ── CLAIM — agent conditions combine as all or any (0552) ──────────────────────────────────────────────────────
  results.push(
    await claim(c, "0552: an agent condition may say match all or any; match alone, or another value, is refused (false, never null)", async () => {
      const w = async (when) => (await c.query(`select rss_valid_agent_when($1::jsonb) v`, [JSON.stringify(when)])).rows[0].v;
      const R = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      for (const [when, why] of [
        [{ min_amount: 10, reps: [R], match: "any" }, "any over amount and reps"],
        [{ stages: ["Demo"], match: "all" }, "all over one stage"],
        [{ min_amount: 10 }, "a 0469 amount with no match"],
        [{ reps: [R], stages: ["Demo"] }, "a 0506 shape with no match"],
      ]) {
        const got = await w(when);
        must(got === true, `${why} gave ${got}, not true`);
      }
      for (const [when, why] of [
        [{ match: "any" }, "match alone"],
        [{ min_amount: 10, match: "either" }, "an unknown match"],
        [{ min_amount: 10, match: 1 }, "a number match"],
        [{ min_amount: 10, match: null }, "a null match"],
        [{}, "an empty condition"],
        [{ min_amount: 10, region: "EU" }, "an unknown key"],
        ["any", "a bare string"],
      ]) {
        const got = await w(when);
        must(got === false, `${why} gave ${got}, not false`);
      }
      must((await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify({ kind: "deal_created", when: { min_amount: 1, stages: ["Demo"], match: "any" } }), JSON.stringify([{ kind: "brief" }])])).rows[0].v === true, "the agents check refused an any-of agent");
    })
  );

  // ── CLAIM — a deal-stage condition on any agent trigger (0506) ──────────────────────────────────────────────
  results.push(
    await claim(c, "0506: an agent condition may name 1 to 20 stages of 1 to 60 characters; earlier conditions stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      must(await ok({ kind: "tracker_heard", tracker_id: T, when: { stages: ["Proposal"] } }, [{ kind: "notify", to: "rep" }]), "a tracker agent at one stage was refused");
      must(await ok({ kind: "deal_gone_quiet", when: { stages: ["Demo", "Proposal"], min_amount: 1000, reps: [T] } }, [{ kind: "brief" }]), "stages with amount and reps were refused");
      must(!(await ok({ kind: "call_linked", when: { stages: [] } }, [{ kind: "brief" }])), "no stages was accepted");
      must(!(await ok({ kind: "call_linked", when: { stages: ["  "] } }, [{ kind: "brief" }])), "a blank stage was accepted");
      must(!(await ok({ kind: "call_linked", when: { stages: ["x".repeat(61)] } }, [{ kind: "brief" }])), "a 61-character stage was accepted");
      must(!(await ok({ kind: "call_linked", when: { stages: Array.from({ length: 21 }, (_, i) => `S${i}`) } }, [{ kind: "brief" }])), "21 stages were accepted");
      must(!(await ok({ kind: "call_linked", when: { stages: [5] } }, [{ kind: "brief" }])), "a number stage was accepted");
      must(!(await ok({ kind: "call_linked", when: { stages: "Demo" } }, [{ kind: "brief" }])), "a string instead of a list was accepted");
      must(!(await ok({ kind: "call_linked", when: { stage: ["Demo"] } }, [{ kind: "brief" }])), "an unknown condition key was accepted");
      must(await ok({ kind: "call_linked", when: { min_amount: 1 } }, [{ kind: "brief" }]), "a 0469 condition was refused");
      must(!(await ok({ kind: "call_linked", when: {} }, [{ kind: "brief" }])), "an empty condition was accepted");
      must(await ok({ kind: "comment_tagged", tag: "ticket" }, [{ kind: "webhook" }]), "a 0505 shape was refused");
    })
  );

  // ── CLAIM — an agent action that runs an on-demand agent (0507) ────────────────────────────────────────────
  results.push(
    await claim(c, "0507: an agent action may run an on-demand agent by id and nothing else; earlier actions stay valid", async () => {
      const ok = async (t, a) => (await c.query(`select rss_valid_agent($1::jsonb, $2::jsonb) v`, [JSON.stringify(t), JSON.stringify(a)])).rows[0].v;
      const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      must(await ok({ kind: "deal_created" }, [{ kind: "on_demand", agent_id: T }]), "an on-demand action was refused");
      must(await ok({ kind: "call_linked", when: { stages: ["Demo"] } }, [{ kind: "on_demand", agent_id: T }, { kind: "notify", to: "rep" }]), "an on-demand action beside a notify was refused");
      must(!(await ok({ kind: "deal_created" }, [{ kind: "on_demand" }])), "an on-demand action with no agent was accepted");
      must(!(await ok({ kind: "deal_created" }, [{ kind: "on_demand", agent_id: "nope" }])), "a non-uuid agent was accepted");
      must(!(await ok({ kind: "deal_created" }, [{ kind: "on_demand", agent_id: T, question: "x" }])), "an extra key was accepted");
      must(!(await ok({ kind: "deal_created" }, [{ kind: "ask", agent_id: T }])), "an unknown action kind was accepted");
      must(await ok({ kind: "deal_created" }, [{ kind: "set_category", category: "commit", reason: "other" }]), "a 0469 action was refused");
      must(await ok({ kind: "call_linked", when: { stages: ["Demo"] } }, [{ kind: "brief" }]), "a 0506 shape was refused");
    })
  );

  // ── CLAIM — agent runs that wait for their owner's approval (0508) ─────────────────────────────────────────
  //
  // C-AI-26: only the agent's owner decides, only on a waiting real run of their company, only once; decisions are
  // append-only; another manager reads them but can't decide; an agent's needs_approval never changes after it is made.
  results.push(
    await claim(c, "0508: only the owner decides a waiting run, once; decisions are append-only; needs_approval is fixed", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000508${n}`;
      const [C, C2, OWN, MGR2, REP, OUT, AG, DEAL] = ["c1", "c2", "a1", "a2", "a3", "a4", "b1", "d1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0508 Co'), ('${C2}','Claim 0508 Other')`);
      await c.query(`insert into auth.users (id) values ('${OWN}'),('${MGR2}'),('${REP}'),('${OUT}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${OWN}','${C}','Member','admin','active',null), ('${MGR2}','${C}','Member','admin','active',null),
        ('${REP}','${C}','Member','staff','active','${OWN}'), ('${OUT}','${C2}','Member','admin','active',null)`);
      await c.query(`insert into agents (id, company_id, owner_id, name, trigger, actions, needs_approval) values ('${AG}','${C}','${OWN}','Gate','{"kind":"deal_created"}','[{"kind":"brief"}]', true)`);
      const run = async (skipped, test = false) => (await c.query(`insert into agent_runs (agent_id, company_id, prospect_id, test, ok, skipped, results) values ('${AG}','${C}','${DEAL}',${test},true,${skipped === null ? "null" : `'${skipped}'`},'[]') returning id`)).rows[0].id;
      const [W1, W2, DONE, TEST] = [await run("Waiting for approval"), await run("Waiting for approval"), await run(null), await run("Waiting for approval", true)];
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const refusedAs = async (u, sql) => {
        await c.query("savepoint k");
        try { await as(u); await c.query(sql); await c.query("reset role"); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const decide = (u, run, d = "approve") => `insert into agent_run_decisions (company_id, run_id, decision, actor_id) values ('${C}', ${run}, '${d}', '${u}')`;
      must(await refusedAs(MGR2, decide(MGR2, W1)), "another manager decided the owner's waiting run");
      must(await refusedAs(REP, decide(REP, W1)), "a rep decided a waiting run");
      must(await refusedAs(OUT, `insert into agent_run_decisions (company_id, run_id, decision, actor_id) values ('${C2}', ${W1}, 'approve', '${OUT}')`), "another company decided the run");
      must(await refusedAs(OWN, decide(OWN, DONE)), "a run that wasn't waiting was decided");
      must(await refusedAs(OWN, decide(OWN, TEST)), "a test run was decided");
      must(await refusedAs(OWN, decide(MGR2, W1)), "the owner recorded a decision as someone else");
      must(!(await refusedAs(OWN, decide(OWN, W1))), "the owner couldn't approve their waiting run");
      must(await refusedAs(OWN, decide(OWN, W1, "decline")), "a run was decided twice");
      must(!(await refusedAs(OWN, decide(OWN, W2, "decline"))), "the owner couldn't decline a waiting run");
      const seen = async (u) => { await as(u); const n = (await c.query(`select count(*)::int n from agent_run_decisions where company_id = '${C}'`)).rows[0].n; await c.query("reset role"); return n; };
      must((await seen(MGR2)) === 2, "another manager can't read the decisions");
      must((await seen(REP)) === 0 && (await seen(OUT)) === 0, "a rep or another company read the decisions");
      await c.query(`update agent_run_decisions set decision = 'decline' where run_id = ${W1}`);
      await c.query(`delete from agent_run_decisions where run_id = ${W2}`);
      must((await c.query(`select count(*)::int n from agent_run_decisions where run_id in (${W1}, ${W2}) and decision in ('approve','decline')`)).rows[0].n === 2
        && (await c.query(`select decision from agent_run_decisions where run_id = ${W1}`)).rows[0].decision === "approve", "a decision was changed or deleted");
      await c.query("savepoint g");
      let changed = true;
      try { await c.query(`update agents set needs_approval = false where id = '${AG}'`); } catch { changed = false; }
      await c.query("rollback to savepoint g");
      must(!changed, "an agent's needs_approval was changed after it was made");
      must((await c.query(`select needs_approval from agents where id = '${AG}'`)).rows[0].needs_approval === true, "needs_approval wasn't kept");
    })
  );

  // C-ENAB-40 follow-up: a rep is told when a manager sets them a coaching plan (0510); every earlier type still holds.
  results.push(
    await claim(c, "0510: coaching_plan_set is a bell type; earlier types still accepted", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000510${n}`;
      const [C, MGR, REP] = ["c1", "a1", "a2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0510 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'), ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${MGR}','${C}','Member','admin','active'), ('${REP}','${C}','Member','staff','active')`);
      const refused = async (sql) => {
        await c.query("savepoint n");
        try { await c.query(sql); await c.query("release savepoint n"); return false; } catch { await c.query("rollback to savepoint n"); return true; }
      };
      const bell = (type) => `insert into manager_notifications (company_id, recipient_id, agent_id, session_id, type, payload) values ('${C}','${REP}','${MGR}',null,'${type}','{"plan_id":"x","goal":"Ask for the sale"}')`;
      must(!(await refused(bell("coaching_plan_set"))), "the coaching-plan type was refused");
      must(!(await refused(bell("coaching_plan_set"))), "a second plan couldn't tell the rep");
      for (const t of ["session_needs_coaching", "agent_ran", "contact_changed"]) must(!(await refused(bell(t))), `an earlier type ${t} was refused`);
      must(await refused(bell("coaching_plan_made")), "an unknown type was accepted");
      await c.query(`set local session_replication_role = origin`);
    })
  );

  // C-ENAB-40 follow-up (0513): the database holds the 3-open-plans cap, so two saves at once can't both pass the route's
  // check. A fourth open plan is refused; ending one makes room; another rep and an ended plan don't count.
  results.push(
    await claim(c, "0513: a rep has at most 3 open coaching plans; an ended plan frees a place; other reps don't count", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000513${n}`;
      const [C, MGR, REP, REP2] = ["c1", "a1", "a2", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0513 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${REP2}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active','${MGR}'), ('${REP2}','${C}','Member','staff','active','${MGR}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint r");
        try { await c.query(sql); await c.query("release savepoint r"); return false; } catch (e) { await c.query("rollback to savepoint r"); return e.code === "23514" ? "cap" : e.message; }
      };
      const plan = (pid, rep = REP) => `insert into coaching_plans (id, company_id, rep_id, author_id, goal, due_on) values ('${pid}','${C}','${rep}','${MGR}','Ask for the sale','2027-01-31')`;
      for (const n of ["b1", "b2", "b3"]) must((await refused(plan(id(n)))) === false, `open plan ${n} was refused`);
      must((await refused(plan(id("b4")))) === "cap", "a fourth open plan was accepted");
      must((await refused(plan(id("b5"), REP2))) === false, "another rep's plan was counted");
      await c.query(`insert into coaching_plan_ends (company_id, plan_id, ended_by) values ('${C}','${id("b1")}','${MGR}')`);
      must((await refused(plan(id("b6")))) === false, "ending a plan didn't free a place");
      must((await refused(plan(id("b7")))) === "cap", "the cap didn't hold after a place was used");
    })
  );

  // C-ENAB-50 follow-up (0512): a deal type can go back to the company default — a new 'default' row, never a delete.
  // Only a type may; it holds no elements; the set view then drops that type so the deal reads the default.
  results.push(
    await claim(c, "0512: a deal type goes back to the default by a new row; the set view drops it; only a type may", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000512${n}`;
      const [C, MGR] = ["c1", "a1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0512 Co')`);
      await c.query(`insert into auth.users (id) values ('${MGR}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${MGR}','${C}','Member','admin','active')`);
      const refused = async (sql) => {
        await c.query("savepoint q");
        try { await c.query(sql); await c.query("release savepoint q"); return false; } catch { await c.query("rollback to savepoint q"); return true; }
      };
      const el = `'[{"letter":"B","name":"Budget","question":"Money?"}]'`;
      const pb = (key, els, type) => `insert into deal_playbooks (company_id, key, name, elements, actor_id, deal_type) values ('${C}','${key}','${key}',${els},'${MGR}',${type === null ? "null" : `'${type}'`})`;
      must(!(await refused(pb("bant", el, null))), "a default was refused");
      must(!(await refused(pb("spiced", el, "renewal"))), "a renewal playbook was refused");
      must(await refused(pb("default", "'[]'", null)), "the default was allowed to point at itself");
      must(await refused(pb("default", el, "renewal")), "a back-to-default row carried elements");
      must(await refused(pb("bant", "'[]'", "upsell")), "a real playbook with no elements was accepted");
      const types = async () => (await c.query(`select coalesce(deal_type, '-') t from deal_playbooks_current where company_id = '${C}' order by 1`)).rows.map((r) => r.t).join(",");
      must((await types()) === "-,renewal", `before: ${await types()}`);
      must(!(await refused(pb("default", "'[]'", "renewal"))), "going back to the default was refused");
      must((await types()) === "-", `after going back the set view still had: ${await types()}`);
      must(!(await refused(pb("meddicc", el, "renewal"))), "a new renewal playbook after going back was refused");
      must((await types()) === "-,renewal", `a new renewal playbook didn't take: ${await types()}`);
      must((await c.query(`select key from deal_playbook_current where company_id = '${C}'`)).rows[0]?.key === "bant", "the default view changed");
      await c.query(`set local session_replication_role = origin`);
    })
  );

  // C-ENAB-50: a playbook per deal type (0511). The type is one of the fixed list; the default view never returns a
  // type's playbook; the set view gives the latest row per (company, type); both read through RLS (another company sees none).
  results.push(
    await claim(c, "0511: a type's playbook never reads as the default; the latest per type is current; RLS holds", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000511${n}`;
      const [C, C2, MGR, OUT] = ["c1", "c2", "a1", "a2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0511 Co'), ('${C2}','Claim 0511 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'), ('${OUT}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${MGR}','${C}','Member','admin','active'), ('${OUT}','${C2}','Member','admin','active')`);
      const refused = async (sql) => {
        await c.query("savepoint p");
        try { await c.query(sql); await c.query("release savepoint p"); return false; } catch { await c.query("rollback to savepoint p"); return true; }
      };
      const el = `'[{"letter":"B","name":"Budget","question":"Money?"}]'`;
      const pb = (key, name, type) => `insert into deal_playbooks (company_id, key, name, elements, actor_id, deal_type) values ('${C}','${key}','${name}',${el},'${MGR}',${type === null ? "null" : `'${type}'`})`;
      must(await refused(pb("bant", "BANT", "partner")), "an unknown deal type was accepted");
      must(!(await refused(pb("bant", "BANT", null))), "a default was refused");
      must(!(await refused(pb("spiced", "SPICED", "renewal"))), "a renewal playbook was refused");
      must(!(await refused(pb("meddicc", "MEDDICC", "renewal"))), "a second renewal playbook was refused");
      await c.query(`set local session_replication_role = origin`);
      const def = (await c.query(`select name from deal_playbook_current where company_id = '${C}'`)).rows;
      must(def.length === 1 && def[0].name === "BANT", `the default view gave ${JSON.stringify(def)}, not the default`);
      const set = (await c.query(`select name, deal_type from deal_playbooks_current where company_id = '${C}' order by deal_type nulls first`)).rows;
      must(set.length === 2 && set[0].name === "BANT" && set[0].deal_type === null && set[1].name === "MEDDICC" && set[1].deal_type === "renewal", `the set view gave ${JSON.stringify(set)}`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select on deal_playbooks, deal_playbooks_current, deal_playbook_current to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`set local "request.jwt.claim.sub" = '${OUT}'`);
      must((await c.query(`select 1 from deal_playbooks_current where company_id = '${C}'`)).rows.length === 0, "another company read the playbooks");
      await c.query(`set local "request.jwt.claim.sub" = '${MGR}'`);
      must((await c.query(`select 1 from deal_playbooks_current where company_id = '${C}'`)).rows.length === 2, "the company couldn't read its own playbooks");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — coaching plans (0509) ──────────────────────────────────────────────────────────────────────────
  //
  // C-ENAB-40: a plan is read by its rep and by a manager whose tree holds the rep — not by a peer, a manager outside
  // the tree or another company; no client writes a plan or an end; plans and ends are append-only; one end per plan;
  // a goal must have words, a rubric item must be an id, and a manager can't make a plan for themselves.
  results.push(
    await claim(c, "0509: coaching plans are read by the rep and their tree's managers only, written by no client, append-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000509${n}`;
      const [C, C2, MGR, MGR2, REP, PEER, OUT, P1] = ["c1", "c2", "a1", "a2", "a3", "a4", "a5", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0509 Co'), ('${C2}','Claim 0509 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${MGR2}'),('${REP}'),('${PEER}'),('${OUT}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${MGR2}','${C}','Member','admin','active',null),
        ('${REP}','${C}','Member','staff','active','${MGR}'), ('${PEER}','${C}','Member','staff','active','${MGR2}'),
        ('${OUT}','${C2}','Member','admin','active',null)`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const plan = (pid, goal, el, rep = REP, by = MGR) => `insert into coaching_plans (id, company_id, rep_id, author_id, goal, element_id, due_on) values ('${pid}','${C}','${rep}','${by}',${goal === null ? "null" : `'${goal}'`},${el === null ? "null" : `'${el}'`},'2026-12-31')`;
      must(await refused(plan(id("b2"), "   ", null)), "a blank goal was accepted");
      must(await refused(plan(id("b3"), "Ask for the sale", "close ask!")), "a rubric item that is not an id was accepted");
      must(await refused(plan(id("b4"), "Ask for the sale", null, MGR, MGR)), "a manager made a plan for themselves");
      must(!(await refused(plan(P1, "Ask for the sale on every call", "close.askForSale"))), "a good plan was refused");
      must(!(await refused(`insert into coaching_plan_ends (company_id, plan_id, ended_by) values ('${C}','${P1}','${MGR}')`)), "a plan couldn't be ended");
      must(await refused(`insert into coaching_plan_ends (company_id, plan_id, ended_by) values ('${C}','${P1}','${MGR}')`), "a plan was ended twice");
      await c.query(`update coaching_plans set goal = 'changed' where id = '${P1}'`);
      await c.query(`delete from coaching_plan_ends where plan_id = '${P1}'`);
      await c.query(`delete from coaching_plans where id = '${P1}'`);
      must((await c.query(`select goal from coaching_plans where id = '${P1}'`)).rows[0]?.goal === "Ask for the sale on every call"
        && (await c.query(`select count(*)::int n from coaching_plan_ends where plan_id = '${P1}'`)).rows[0].n === 1, "a plan or its end was changed or deleted");
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
      };
      const seen = async (u) => { await as(u); const p = (await c.query(`select count(*)::int n from coaching_plans where id = '${P1}'`)).rows[0].n; const e = (await c.query(`select count(*)::int n from coaching_plan_ends where plan_id = '${P1}'`)).rows[0].n; await c.query("reset role"); return [p, e]; };
      must(JSON.stringify(await seen(REP)) === "[1,1]", "the rep can't read their plan and its end");
      must(JSON.stringify(await seen(MGR)) === "[1,1]", "the rep's manager can't read the plan");
      must(JSON.stringify(await seen(PEER)) === "[0,0]" && JSON.stringify(await seen(OUT)) === "[0,0]", "a peer or another company read the plan");
      must(JSON.stringify(await seen(MGR2)) === "[0,0]", "a manager whose tree doesn't hold the rep read the plan");
      const refusedAs = async (u, sql) => {
        await c.query("savepoint w");
        try { await as(u); await c.query(sql); await c.query("reset role"); await c.query("release savepoint w"); return false; } catch { await c.query("rollback to savepoint w"); return true; }
      };
      must(await refusedAs(MGR, plan(id("b5"), "Client write", null)), "a client wrote a plan");
      must(await refusedAs(MGR, `insert into coaching_plan_ends (company_id, plan_id, ended_by) values ('${C}','${P1}','${MGR}')`), "a client wrote a plan end");
    })
  );

  // ── CLAIM — course quizzes (0473) ───────────────────────────────────────────────────────────────────────────
  //
  // C-ENAB-22: a quiz step's questions are in shape and only on a quiz step; its answer key fits the quiz and is read
  // by the company's managers only — never by a rep; a rep's tries are theirs and their manager's to read, kept as
  // written.
  results.push(
    await claim(c, "0473: quizzes in shape; the answer key fits its quiz and only managers read it; tries are append-only and private", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000473${n}`;
      const [C, C2, MGR, REP, PEER, OUT, CO, AS] = ["c1", "c2", "a1", "a2", "a3", "a4", "e1", "f1"].map(id);
      const [Q, L] = ["0a000000-0000-4000-8000-000000000001", "0a000000-0000-4000-8000-000000000002"];
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0473 Co'), ('${C2}','Claim 0473 Other')`);
      await c.query(`insert into auth.users (id) values ('${MGR}'),('${REP}'),('${PEER}'),('${OUT}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status, manager_id) values
        ('${MGR}','${C}','Member','admin','active',null), ('${REP}','${C}','Member','staff','active','${MGR}'),
        ('${PEER}','${C}','Member','staff','active',null), ('${OUT}','${C2}','Member','staff','active',null)`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`insert into training_courses (id, company_id, title, created_by) values ('${CO}','${C}','Discovery','${MGR}')`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const QUIZ = { pass: 80, questions: [{ q: "What comes first?", choices: ["Pitch", "Discovery", "Close"] }, { q: "Ask open questions?", choices: ["Yes", "No"] }] };
      const step = (uid, pos, kind, quiz, extra = "") => `insert into training_course_steps (company_id, course_id, version, position, step_uid, kind, title, body, quiz, created_by${extra ? ", link_url" : ""}) values ('${C}','${CO}',1,${pos},'${uid}','${kind}','Step','${kind === "lesson" ? "Read this" : ""}',${quiz === null ? "null" : `'${JSON.stringify(quiz)}'::jsonb`},'${MGR}'${extra ? `, '${extra}'` : ""})`;
      for (const [bad, why] of [
        [{ ...QUIZ, pass: 40 }, "a pass mark under 50"],
        [{ ...QUIZ, questions: [] }, "no questions"],
        [{ ...QUIZ, questions: [{ q: "Q", choices: ["A"] }] }, "one choice"],
        [{ ...QUIZ, questions: [{ q: "Q", choices: ["A", "a"] }] }, "a choice listed twice"],
        [{ ...QUIZ, questions: [{ q: "Q", choices: ["A", "B"], answer: 0 }] }, "the answer on the question"],
        [{ ...QUIZ, extra: 1 }, "an unknown key"],
      ]) must(await refused(step(Q, 1, "quiz", bad)), `a quiz with ${why} was accepted`);
      must(await refused(step(Q, 1, "quiz", null)), "a quiz step without questions was accepted");
      must(await refused(step(L, 1, "lesson", QUIZ)), "a lesson carrying questions was accepted");
      must(await refused(step(Q, 1, "quiz", QUIZ, "https://example.com")), "a quiz with a link was accepted");
      must(!(await refused(step(Q, 1, "quiz", QUIZ))), "a good quiz step was refused");
      must(!(await refused(step(L, 2, "lesson", null))), "a lesson was refused");
      const key = (uid, answers) => `insert into training_quiz_keys (company_id, course_id, version, step_uid, answers, created_by) values ('${C}','${CO}',1,'${uid}','${JSON.stringify(answers)}'::jsonb,'${MGR}')`;
      must(await refused(key(Q, [1])), "a key with too few answers was accepted");
      must(await refused(key(Q, [1, 2])), "a key naming a choice the question doesn't have was accepted");
      must(await refused(key(Q, [1, 0.5])), "a key with a fraction was accepted");
      must(await refused(key(L, [0])), "a key for a lesson was accepted");
      must(!(await refused(key(Q, [1, 0]))), "a fitting key was refused");
      await c.query(`insert into training_course_assignments (id, company_id, course_id, rep_id, assigned_by, due_at) values ('${AS}','${C}','${CO}','${REP}','${MGR}', now() + interval '7 days')`);
      await c.query(`insert into training_quiz_attempts (company_id, assignment_id, step_uid, version, rep_id, answers, total, correct, passed) values ('${C}','${AS}','${Q}',1,'${REP}','[1,1]',2,1,false)`);
      must(await refused(`insert into training_quiz_attempts (company_id, assignment_id, step_uid, version, rep_id, answers, total, correct, passed) values ('${C}','${AS}','${Q}',1,'${REP}','[1,1]',2,3,true)`), "a try with more right than asked was accepted");
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      const as = async (u) => {
        await c.query(`set local role authenticated`);
        await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      };
      const count = async (u, sql) => { await as(u); const n = (await c.query(sql)).rows[0].n; await c.query(`reset role`); return n; };
      const keys = `select count(*)::int n from training_quiz_keys where course_id = '${CO}'`;
      must((await count(MGR, keys)) === 1, "the manager can't read the answer key");
      must((await count(REP, keys)) === 0 && (await count(PEER, keys)) === 0 && (await count(OUT, keys)) === 0, "a rep or another company read the answer key");
      must((await count(REP, `select count(*)::int n from training_course_steps where course_id = '${CO}' and kind = 'quiz'`)) === 1, "the rep can't read the quiz's questions");
      const tries = `select count(*)::int n from training_quiz_attempts where assignment_id = '${AS}'`;
      must((await count(REP, tries)) === 1 && (await count(MGR, tries)) === 1, "the rep or their manager can't read the tries");
      must((await count(PEER, tries)) === 0 && (await count(OUT, tries)) === 0, "someone else read the rep's tries");
      await as(REP);
      must(await refused(`insert into training_quiz_attempts (company_id, assignment_id, step_uid, version, rep_id, answers, total, correct, passed) values ('${C}','${AS}','${Q}',1,'${REP}','[1,0]',2,2,true)`), "a rep wrote their own passing try");
      must(await refused(key(Q, [0, 0])), "a rep wrote an answer key");
      await c.query(`reset role`);
      await c.query(`update training_quiz_attempts set passed = true where assignment_id = '${AS}'`);
      await c.query(`update training_quiz_keys set answers = '[0,0]' where course_id = '${CO}'`);
      await c.query(`delete from training_quiz_attempts where assignment_id = '${AS}'`);
      const t = (await c.query(`select passed from training_quiz_attempts where assignment_id = '${AS}'`)).rows;
      const k = (await c.query(`select answers from training_quiz_keys where course_id = '${CO}'`)).rows;
      must(t.length === 1 && t[0].passed === false, "a try was changed or removed");
      must(k.length === 1 && JSON.stringify(k[0].answers) === "[1,0]", "an answer key was changed");
    })
  );

  // ── CLAIM — custom redaction terms (0474) ───────────────────────────────────────────────────────────────────
  //
  // C-SEC-15: a list is in shape (2-60 plain characters each, no repeats ignoring case, at most 100); only the service
  // role reads or writes it (a signed-in user, admin or not, gets nothing and writes nothing); kept as written.
  results.push(
    await claim(c, "0536: the durability notice takes the check row lock and an already-notified check raises nothing", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000536${n}`;
      const [C, V, K] = ["c1", "71", "81"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0536')`);
      await c.query(`insert into support_conversations (id, company_id) values ('${V}','${C}')`);
      // Notified by an overlapping sweep that committed first: stamped, and that sweep's event is its own.
      await c.query(`insert into support_durability_checks (id, conversation_id, company_id, scheduled_for, due_notified_at) values ('${K}','${V}','${C}', now() - interval '1 day', now())`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`select emit_care_durability_due_event('${K}')`);
      const ev = (await c.query(`select count(*)::int n from events where company_id = '${C}' and kind = 'care.conversation.durability_due'`)).rows[0].n;
      must(ev === 0, `a check already notified raised another notice (${ev})`);
      const def = (await c.query(`select pg_get_functiondef('emit_care_durability_due_event(uuid)'::regprocedure) d`)).rows[0].d;
      must(/where id = p_check_id for update/i.test(def), "the notice no longer locks the check row before checking for an existing event");
    })
  );

  results.push(
    await claim(c, "0535: kpi_agent_pairs lists each (company, agent) pair once, in the given contexts only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000535${n}`;
      const [C, C2, A, B] = ["c1", "c2", "a1", "b1"].map(id);
      const sid = (i) => `fe000000-0000-4000-8000-00000535${String(i).padStart(4, "0")}`;
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0535 Co'),('${C2}','Claim 0535 Other')`);
      await c.query(`insert into auth.users (id) values ('${A}'),('${B}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${A}','${C2}','Member','active'),('${B}','${C}','Member','active')`);
      // A moved companies: sessions in both. B has only a phone session, outside the asked context.
      const rows = [[C, A, "in_person"], [C, A, "in_person"], [C2, A, "in_person"], [C, B, "phone"]];
      for (const [i, [co, ag, ctx]] of rows.entries()) {
        await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at) values ($1, $2, $3, $4, now())`, [sid(i), co, ag, ctx]);
      }
      await c.query(`set local session_replication_role = origin`);
      const got = (await c.query(`select company_id, agent_id from kpi_agent_pairs(array['in_person']) where agent_id in ('${A}','${B}') order by company_id`)).rows.map((r) => `${r.company_id.slice(-2)}:${r.agent_id.slice(-2)}`);
      must(JSON.stringify(got) === JSON.stringify(["c1:a1", "c2:a1"]), `pairs were ${JSON.stringify(got)}, wanted one per company for the moved agent and none for the phone-only one`);
      const granted = (await c.query(`select has_function_privilege('authenticated', 'kpi_agent_pairs(text[])', 'execute') g`)).rows[0].g;
      must(granted === false, "a signed-in user can call kpi_agent_pairs");
    })
  );

  results.push(
    await claim(c, "0534: transcript_recovery_candidates mirrors isRecoverable — healthy calls never fill the window", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000534${n}`;
      const [C, C2, REP] = ["c1", "c2", "a1"].map(id);
      // One session per branch: name → [speakers, has audio, marker set, company].
      const cases = {
        blank: [[], true, false, C],
        two_sided: [["agent", "customer"], true, false, C],
        two_sided_unknown: [["agent", "customer", "unknown"], true, false, C],
        customer_only: [["customer"], true, false, C],
        agent_only: [["agent"], true, false, C],
        customer_unknown: [["customer", "unknown"], true, false, C],
        unknown_only: [["unknown"], true, false, C],
        marker_set: [[], true, true, C],
        no_audio: [[], false, false, C],
        other_company: [[], true, false, C2],
      };
      const names = Object.keys(cases);
      const sid = (i) => `fe000000-0000-4000-8000-00000534${String(i).padStart(4, "0")}`;
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0534 Co'),('${C2}','Claim 0534 Other')`);
      await c.query(`insert into auth.users (id) values ('${REP}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${REP}','${C}','Member','active')`);
      for (const [i, name] of names.entries()) {
        const [speakers, audio, marker, co] = cases[name];
        await c.query(
          `insert into coaching_sessions (id, company_id, agent_id, context, started_at, audio_asset_url, auto_recover_attempted_at)
           values ($1, $2, $3, 'phone', $4, $5, $6)`,
          [sid(i), co, REP, `2026-11-${String(10 + i).padStart(2, "0")}T10:00:00Z`, audio ? `assets-v1/${co}/x.webm` : null, marker ? "2026-12-01T00:00:00Z" : null],
        );
        for (const [j, sp] of speakers.entries()) {
          await c.query(`insert into coaching_transcript_segments (session_id, speaker, text, seq, version) values ($1, $2, 'x', $3, 1)`, [sid(i), sp, j + 1]);
        }
      }
      await c.query(`set local session_replication_role = origin`);
      const got = (await c.query(`select id from transcript_recovery_candidates(200, '${C}')`)).rows.map((r) => names[parseInt(r.id.slice(-4), 10)]);
      const want = ["blank", "agent_only", "customer_unknown", "unknown_only"];
      must(JSON.stringify(got) === JSON.stringify(want), `candidates were ${JSON.stringify(got)}, wanted ${JSON.stringify(want)} oldest first`);
      const all = (await c.query(`select id from transcript_recovery_candidates(200)`)).rows.map((r) => names[parseInt(r.id.slice(-4), 10)]);
      must(all.includes("other_company"), "with no company the other company's candidate was missing");
      const granted = (await c.query(`select has_function_privilege('authenticated', 'transcript_recovery_candidates(int, uuid)', 'execute') g`)).rows[0].g;
      must(granted === false, "a signed-in user can call the candidates function");
    })
  );

  results.push(
    await claim(c, "0537: the Sales Coach leaderboard counts in-person points and deals only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000537${n}`;
      const [C, REP, S_IN, S_VID, S_IN_SOLD, S_PH_SOLD] = ["c1", "a1", "b1", "b2", "b3", "b4"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0537 Co')`);
      await c.query(`insert into auth.users (id, email) values ('${REP}','r@c537.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${REP}','${C}','Member','active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at, outcome) values
        ('${S_IN}','${C}','${REP}','in_person','2026-12-01T10:00:00Z', null),
        ('${S_VID}','${C}','${REP}','video','2026-12-02T10:00:00Z', null),
        ('${S_IN_SOLD}','${C}','${REP}','in_person','2026-12-03T10:00:00Z','sold'),
        ('${S_PH_SOLD}','${C}','${REP}','phone','2026-12-04T10:00:00Z','sold')`);
      await c.query(`insert into agent_point_ledger (company_id, agent_id, session_id, points, reason) values
        ('${C}','${REP}','${S_IN}', 60, 'session_score'),
        ('${C}','${REP}','${S_VID}', 90, 'session_score'),
        ('${C}','${REP}', null, -5, 'correction')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [REP, JSON.stringify({ sub: REP, role: "authenticated" })]);
      const rows = (await c.query(`select * from gamification_leaderboard('all')`)).rows;
      must(rows.length === 1, `expected one row, got ${rows.length}`);
      const r = rows[0];
      // In person: the 60 pitch and the -5 correction (no session = in person); the 90 video pitch is Remote Sales.
      must(Number(r.total_points) === 55, `total was ${r.total_points}, wanted 55 (the video pitch counted)`);
      must(r.sessions === 1 && r.best_points === 60, `sessions ${r.sessions} best ${r.best_points}, wanted 1 and 60`);
      // Deals: the sold in-person session counts; the sold phone call is Remote Sales.
      must(r.deals === 1, `deals were ${r.deals}, wanted 1 (the phone sale counted)`);
    })
  );

  results.push(
    await claim(c, "0533: a company with active members keeps an active admin; a stale same-company invitation does not demote", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000533${n}`;
      const [C, A1, A2, M, SOLO_C, SOLO] = ["c1", "a1", "a2", "b1", "c2", "a3"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0533 Co'),('${SOLO_C}','Claim 0533 Solo')`);
      await c.query(`insert into auth.users (id, email) values ('${A1}','a1@c533.test'),('${A2}','a2@c533.test'),('${M}','m@c533.test'),('${SOLO}','s@c533.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${A1}','${C}','CEO','active'),('${A2}','${C}','COO','active'),('${M}','${C}','Member','active'),('${SOLO}','${SOLO_C}','CEO','active')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`set constraints profiles_keep_an_admin immediate`);
      const refusedCode = async (sql) => {
        await c.query("savepoint t");
        try {
          await c.query(sql);
          await c.query("release savepoint t");
          return null;
        } catch (e) {
          await c.query("rollback to savepoint t");
          return e?.code ?? "other";
        }
      };
      must((await refusedCode(`update profiles set role = 'Member' where id = '${A2}'`)) === null, "demoting one of two admins was refused");
      must((await refusedCode(`update profiles set role = 'Member' where id = '${A1}'`)) === "P0410", "demoting the last admin with a member left was allowed");
      must((await refusedCode(`update profiles set status = 'removed' where id = '${A1}'`)) === "P0410", "removing the last admin with a member left was allowed");
      must((await refusedCode(`update profiles set status = 'removed' where id = '${SOLO}'`)) === null, "a solo admin leaving an empty company was refused");
      // A stale Member invitation accepted by the company's admin keeps the admin role.
      await c.query(`insert into team_invitations (company_id, email, role, code, invited_by, expires_at) values ('${C}','a1@c533.test','Member','c533-code','${A1}', now() + interval '1 day')`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [A1, JSON.stringify({ sub: A1, role: "authenticated" })]);
      await c.query(`select accept_invitation('c533-code')`);
      const role = (await c.query(`select role from profiles where id = '${A1}'`)).rows[0].role;
      must(role === "CEO", `a stale same-company invitation changed the admin's role to ${role}`);
    })
  );

  results.push(
    await claim(c, "0532: close_problem closes a problem once; a second close raises P0409 and appends nothing", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000532${n}`;
      const [C, ADM, P] = ["c1", "a1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0532 Co')`);
      await c.query(`insert into auth.users (id) values ('${ADM}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${ADM}','${C}','admin','admin','active')`);
      await c.query(`insert into problems (id, company_id, kind, title, status) values ('${P}','${C}','harness','Claim 0532','surfaced')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [ADM, JSON.stringify({ sub: ADM, role: "authenticated" })]);
      const close = () => c.query(`select close_problem('${P}', 'Re-scoped', 'The root cause was an unowned dependency now owned.', null) r`);
      const first = (await close()).rows[0].r;
      must(!!first, "the first close returned no resolution");
      await c.query("savepoint again");
      let code = null;
      try {
        await close();
      } catch (e) {
        code = e?.code ?? "other";
      }
      await c.query("rollback to savepoint again");
      must(code === "P0409", `a second close was not refused with P0409 (got ${code})`);
      const n = (await c.query(`select count(*)::int n from resolutions where problem_id = '${P}'`)).rows[0].n;
      must(n === 1, `a second resolution was appended (${n})`);
    })
  );

  results.push(
    await claim(c, "0474: custom redaction terms — in shape; service role only; append-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000474${n}`;
      const [C, ADM] = ["c1", "a1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0474 Co')`);
      await c.query(`insert into auth.users (id) values ('${ADM}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values ('${ADM}','${C}','Member','admin','active')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const put = (terms) => `insert into company_redaction_terms (company_id, terms, set_by) values ('${C}', '${JSON.stringify(terms).replace(/'/g, "''")}'::jsonb, '${ADM}')`;
      for (const [bad, why] of [
        [["x"], "a one-character term"],
        [["y".repeat(61)], "a 61-character term"],
        [["Acme", "ACME"], "a repeat ignoring case"],
        [[" Acme"], "an untrimmed term"],
        [["a*b"], "a pattern character"],
        [["-lead"], "a term starting with a dash"],
        [[1], "a number"],
        [Array.from({ length: 101 }, (_, i) => `term${i}`), "101 terms"],
        [{ a: "b" }, "an object"],
      ]) must(await refused(put(bad)), `a list with ${why} was accepted`);
      must(!(await refused(put(["Project Falcon", "AT&T", "O'Brien Co.", "X-7"]))), "a good list was refused");
      must(!(await refused(put([]))), "an empty list (off) was refused");
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [ADM, JSON.stringify({ sub: ADM, role: "authenticated" })]);
      const seen = (await c.query(`select count(*)::int n from company_redaction_terms`)).rows[0].n;
      must(seen === 0, "a signed-in admin read the list directly");
      must(await refused(put(["Sneaky"])), "a signed-in admin wrote the list directly");
      await c.query(`reset role`);
      await c.query(`update company_redaction_terms set terms = '[]' where company_id = '${C}'`);
      await c.query(`delete from company_redaction_terms where company_id = '${C}'`);
      const rows = (await c.query(`select terms from company_redaction_terms where company_id = '${C}' order by id`)).rows;
      must(rows.length === 2 && rows[0].terms.length === 4, "a saved list was changed or removed");
    })
  );

  // Review 2026-12-15 (0539): companies' update policy is tenant-only, so every column no guard named was writable by
  // any member — the §3.4 control window's anchor and skip, the Coach switch, the pilot module lock.
  results.push(
    await claim(c, "0539: only a company admin changes the company row; a Sales Coach manager only the deal target; the module lock is server-only", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000005${n}`;
      const [C, C2, ADM, SCM, REP, GONE] = ["c1", "c2", "a1", "a2", "a3", "a4"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name, cycle_started_at) values ('${C}','Claim 0539 Co', now()),('${C2}','Claim 0539 Other', now())`);
      await c.query(`insert into auth.users (id) values ('${ADM}'),('${SCM}'),('${REP}'),('${GONE}')`);
      await c.query(`insert into profiles (id, company_id, role, sales_coach_role, status) values
        ('${ADM}','${C}','CEO',null,'active'), ('${SCM}','${C}','Member','admin','active'), ('${REP}','${C}','Member','staff','active'), ('${GONE}','${C}','CEO',null,'removed')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      const upd = (set) => `update companies set ${set} where id = '${C}'`;

      await as(REP);
      must(await refused(upd(`cycle_started_at = now() - interval '40 days'`)), "a rep backdated the control window");
      must(await refused(upd(`cycle_control_skipped_at = now(), cycle_control_skip_reason = 'because I said so, twenty chars'`)), "a rep recorded a control skip");
      must(await refused(upd(`name = 'Renamed by a rep'`)), "a rep renamed the company");
      must(await refused(upd(`sales_coach_monthly_deal_target = 99`)), "a rep set the deal target");
      must(await refused(upd(`access_module = 'care'`)), "a rep changed the module lock");
      must(!(await refused(upd(`name = 'Claim 0539 Co'`))), "a no-change write was refused");
      await as(GONE);
      {
        // A removed person: the policy already hides the row (no error, zero rows) or the guard refuses — either way unchanged.
        await c.query("savepoint g");
        let n = 0;
        try { n = (await c.query(upd(`name = 'Renamed by a removed CEO'`))).rowCount ?? 0; await c.query("release savepoint g"); } catch { await c.query("rollback to savepoint g"); }
        must(n === 0, "a removed CEO changed the company");
      }
      await as(SCM);
      must(!(await refused(upd(`sales_coach_monthly_deal_target = 40`))), "a Sales Coach manager couldn't set the deal target");
      must(await refused(upd(`sales_coach_monthly_deal_target = 41, name = 'Also renamed'`)), "a Sales Coach manager changed more than the deal target");
      await as(ADM);
      must(!(await refused(upd(`name = 'Renamed by the CEO', default_theme = 'dark'`))), "a company admin couldn't change the company's settings");
      must(await refused(upd(`access_module = 'sales_coach'`)), "an admin changed the module lock");
      await c.query(`reset role`);
      const row = (await c.query(`select name, sales_coach_monthly_deal_target as t from companies where id = '${C}'`)).rows[0];
      must(row.name === "Renamed by the CEO" && row.t === 40, `the row reads ${JSON.stringify(row)}`);
      await c.query(`update companies set access_module = 'care' where id = '${C}'`);
      must((await c.query(`select access_module from companies where id = '${C}'`)).rows[0].access_module === "care", "the server couldn't set the module lock");
    })
  );

  // Review 2026-12-15: removal is soft and keeps the session, and 21 tables' policies read the caller's role from
  // profiles with no status term. What holds them is "own profile - select" refusing a removed person their own row, so
  // each `exists (select … from profiles where id = auth.uid() …)` finds nothing. This pins that: a change to the
  // profiles read policy that let a removed person see their row would reopen every one of those tables.
  results.push(
    await claim(c, "removed people: a removed admin writes nothing to C.A.R.E settings or departments (profiles hide their row); an active admin still does", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000006${n}`;
      const [C, ADM, GONE, D] = ["c1", "a1", "a2", "d1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0540 Co')`);
      await c.query(`insert into auth.users (id) values ('${ADM}'),('${GONE}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ADM}','${C}','CEO','active'), ('${GONE}','${C}','CEO','removed')`);
      await c.query(`insert into care_tenant_config (company_id) values ('${C}') on conflict do nothing`);
      await c.query(`insert into departments (id, company_id, name) values ('${D}','${C}','Sales')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
      const changed = async (sql) => {
        await c.query("savepoint k");
        try { const n = (await c.query(sql)).rowCount ?? 0; await c.query("release savepoint k"); return n > 0; } catch { await c.query("rollback to savepoint k"); return false; }
      };
      await as(GONE);
      must(!(await changed(`update care_tenant_config set widget_greeting = 'Hijacked' where company_id = '${C}'`)), "a removed admin changed the C.A.R.E settings");
      must(!(await changed(`update departments set name = 'Hijacked' where id = '${D}'`)), "a removed admin renamed a department");
      must(!(await changed(`insert into departments (company_id, name) values ('${C}','Hijacked')`)), "a removed admin created a department");
      await as(ADM);
      must(await changed(`update care_tenant_config set widget_greeting = 'Hello' where company_id = '${C}'`), "an active admin couldn't change the C.A.R.E settings");
      must(await changed(`update departments set name = 'Sales team' where id = '${D}'`), "an active admin couldn't rename a department");
    })
  );

  results.push(
    await claim(c, "0540: the leaderboard week starts at the company midnight, and an unreadable timezone reads as UTC", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000540${n}`;
      const [C, REP, S1, C2, REP2, S2] = ["c1", "a1", "b1", "c2", "a2", "b2"].map(id);
      const TZ = "Pacific/Kiritimati"; // UTC+14: its Monday midnight is never the UTC one
      const b = (await c.query(`select date_trunc('week', now() at time zone $1) at time zone $1 as l, date_trunc('week', now()) as u`, [TZ])).rows[0];
      const local = new Date(b.l).getTime();
      const utc = new Date(b.u).getTime();
      // One sale a minute after the EARLIER of the two week starts: inside exactly one of the two weeks.
      const at = new Date(Math.min(local, utc) + 60_000).toISOString();
      const inLocalWeek = local < utc;
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name, timezone) values ('${C}','Claim 0540 Co','${TZ}'), ('${C2}','Claim 0540 Bad','Not/AZone')`);
      await c.query(`insert into auth.users (id, email) values ('${REP}','r@c540.test'), ('${REP2}','r2@c540.test')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${REP}','${C}','Member','active'), ('${REP2}','${C2}','Member','active')`);
      await c.query(`insert into coaching_sessions (id, company_id, agent_id, context, started_at, outcome) values
        ('${S1}','${C}','${REP}','in_person','${at}','sold'), ('${S2}','${C2}','${REP2}','in_person', now(),'sold')`);
      await c.query(`insert into agent_point_ledger (company_id, agent_id, session_id, points, reason, created_at) values
        ('${C}','${REP}','${S1}', 40, 'session_score','${at}'), ('${C2}','${REP2}','${S2}', 10, 'session_score', now())`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`set local role authenticated`);
      const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated" })]);
      await as(REP);
      const rows = (await c.query(`select * from gamification_leaderboard('week')`)).rows;
      const counted = rows.length === 1 && Number(rows[0].total_points) === 40 && rows[0].deals === 1;
      must(counted === inLocalWeek, `the sale at ${at} ${counted ? "counted" : "did not count"} this week; in the company week it ${inLocalWeek ? "does" : "does not"} (local start ${new Date(local).toISOString()}, UTC start ${new Date(utc).toISOString()})`);
      await as(REP2);
      const bad = (await c.query(`select * from gamification_leaderboard('month')`)).rows;
      must(bad.length === 1 && Number(bad[0].total_points) === 10, `an unreadable timezone gave ${bad.length} rows`);
    })
  );

  // Review 2026-12-17 (0544): four insert policies checked the company and not the author, so a member could write a
  // task message (copied into events.actor), a schedule request, a topic or a decision dialogue in a colleague's name.
  results.push(
    await claim(c, "0544: a member writes task messages, schedule events, topics and decision dialogues as themselves or no one, never as a colleague", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000544${n}`;
      const [C, ME, PEER, T] = ["c1", "a1", "a2", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0544 Co')`);
      await c.query(`insert into auth.users (id) values ('${ME}'),('${PEER}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ME}','${C}','Member','active'),('${PEER}','${C}','Member','active')`);
      await c.query(`insert into tasks (id, company_id, title) values ('${T}','${C}','Claim 0544 task')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant usage on schema auth to authenticated`);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [ME, JSON.stringify({ sub: ME, role: "authenticated" })]);
      const msg = (author) => `insert into task_messages (task_id, company_id, author_id, kind, body) values ('${T}','${C}',${author},'message','hi')`;
      const ev = (actor) => `insert into schedule_event (company_id, type, actor_id, payload) values ('${C}','TIMEOFF_REQUESTED',${actor},'{}')`;
      const topic = (by) => `insert into chat_topics (company_id, title, created_by) values ('${C}','Claim 0544 topic',${by})`;
      const dlg = (by) => `insert into decision_dialogues (company_id, situation, user_diagnosis, user_proposal, created_by) values ('${C}','s','d','p',${by})`;
      // Each refusal below is paired with the same statement accepted as the caller, so a refusal is the author rule.
      for (const [label, make] of [["a task message", msg], ["a schedule event", ev], ["a topic", topic], ["a decision dialogue", dlg]]) {
        must(await refused(make(`'${PEER}'`)), `${label} was written in a colleague's name`);
      }
      must(!(await refused(msg(`'${ME}'`))), "a member couldn't post a task message as themselves");
      must(!(await refused(ev(`'${ME}'`))), "a member couldn't request time off as themselves");
      must(!(await refused(topic(`'${ME}'`))), "a member couldn't raise a topic as themselves");
      must(!(await refused(dlg("null"))), "a decision dialogue with no author, as the app writes it, was refused");
      must(!(await refused(dlg(`'${ME}'`))), "a member couldn't record a decision dialogue as themselves");
      await c.query(`reset role`);
      const actors = (await c.query(`select actor from events where subject = 'task:${T}'`)).rows.map((r) => r.actor);
      must(actors.length === 1 && actors[0] === ME, `the task's event log names ${JSON.stringify(actors)}`);
    })
  );

  // ── CLAIM — 0545: a finance user writes vendors and customers as themselves, edits a colleague's, never re-attributes ──
  results.push(
    await claim(c, "0545: a finance user creates vendors and customers as themselves or no one, still edits a colleague's, and can't change who created one", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000545${n}`;
      const [C, ME, PEER, VEN] = ["c1", "a1", "a2", "d1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0545 Co')`);
      await c.query(`insert into auth.users (id) values ('${ME}'),('${PEER}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ME}','${C}','Member','active'),('${PEER}','${C}','Member','active')`);
      await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${ME}','accountant'),('${C}','${PEER}','accountant')`);
      await c.query(`insert into fin_vendors (id, company_id, name, created_by) values ('${VEN}','${C}','Peer vendor','${PEER}')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { await c.query(sql); await c.query("release savepoint k"); return false; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [ME, JSON.stringify({ sub: ME, role: "authenticated", aal: "aal2" })]);
      const vendor = (name, by) => `insert into fin_vendors (company_id, name, created_by) values ('${C}','${name}',${by})`;
      const customer = (name, by) => `insert into fin_customers (company_id, name, created_by) values ('${C}','${name}',${by})`;
      // Each refusal is paired with the same statement accepted as the caller, so a refusal is the author rule.
      must(await refused(vendor("Forged vendor", `'${PEER}'`)), "a vendor was created in a colleague's name");
      must(await refused(customer("Forged customer", `'${PEER}'`)), "a customer was created in a colleague's name");
      must(!(await refused(vendor("My vendor", `'${ME}'`))), "a finance user couldn't create a vendor as themselves");
      must(!(await refused(customer("My customer", `'${ME}'`))), "a finance user couldn't create a customer as themselves");
      must(!(await refused(vendor("No author vendor", "null"))), "a vendor with no author, as the seed writes, was refused");
      // Editing stays open to the team (the trap 0545 avoids): the colleague's vendor is renamed by me.
      const renamed = await c.query(`update fin_vendors set name = 'Peer vendor renamed' where id = '${VEN}' returning id`);
      must(renamed.rowCount === 1, "a finance user couldn't edit a vendor a colleague created");
      must(await refused(`update fin_vendors set created_by = '${ME}' where id = '${VEN}'`), "an edit re-attributed a colleague's vendor");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — 0546: only an admin triages feedback or edits the checklist; a report's words and author never change ──
  results.push(
    await claim(c, "0546: a teammate can't edit a colleague's feedback or the checklist; an admin triages but can't rewrite a report", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000546${n}`;
      const [C, ADM, MEM, PEER, FB, ST] = ["c1", "a1", "a2", "a3", "f1", "b1"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0546 Co')`);
      await c.query(`insert into auth.users (id) values ('${ADM}'),('${MEM}'),('${PEER}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ADM}','${C}','admin','active'),('${MEM}','${C}','Member','active'),('${PEER}','${C}','Member','active')`);
      await c.query(`insert into feedback (id, company_id, author_id, kind, title, body) values ('${FB}','${C}','${PEER}','bug','Peer report','What the peer wrote')`);
      await c.query(`insert into smoke_test_versions (id, company_id, label) values ('${ST}','${C}','Checklist')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { const r = await c.query(sql); await c.query("release savepoint k"); return r.rowCount === 0; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const as = (who) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [who, JSON.stringify({ sub: who, role: "authenticated", aal: "aal2" })]);
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await as(MEM);
      must(await refused(`update feedback set body = 'rewritten' where id = '${FB}'`), "a teammate rewrote a colleague's feedback");
      must(await refused(`update feedback set author_id = '${MEM}' where id = '${FB}'`), "a teammate took over a colleague's feedback");
      must(await refused(`update feedback set status = 'resolved' where id = '${FB}'`), "a teammate triaged feedback");
      must(await refused(`update smoke_test_versions set label = 'Mine now' where id = '${ST}'`), "a teammate rewrote the checklist");
      await as(ADM);
      // Each refusal above is paired with an accepted admin edit, so the refusal is the admin rule, not a broken table.
      const triaged = await c.query(`update feedback set status = 'triaged', triaged_by = '${ADM}', triaged_at = now() where id = '${FB}' returning id`);
      must(triaged.rowCount === 1, "an admin couldn't triage feedback");
      const relabeled = await c.query(`update smoke_test_versions set label = 'Checklist v2' where id = '${ST}' returning id`);
      must(relabeled.rowCount === 1, "an admin couldn't edit the checklist");
      must(await refused(`update feedback set body = 'admin rewrite' where id = '${FB}'`), "an admin rewrote what a reporter wrote");
      must(await refused(`update feedback set author_id = '${ADM}' where id = '${FB}'`), "an admin re-attributed a report");
      await c.query(`reset role`);
    })
  );

  // ── CLAIM — 0547: deletes and invitation cancels follow the app's rules ──
  results.push(
    await claim(c, "0547: a teammate can't cancel another's invitation or delete a team-member row; the inviter and an admin still can", async () => {
      const id = (n) => `fe000000-0000-4000-8000-0000000547${n}`;
      const [C, ADM, MEM, INV_A, INV_M, INV_X, TM] = ["c1", "a1", "a2", "b1", "b2", "b3", "e2"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim 0547 Co')`);
      await c.query(`insert into auth.users (id) values ('${ADM}'),('${MEM}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${ADM}','${C}','admin','active'),('${MEM}','${C}','Member','active')`);
      await c.query(`insert into team_invitations (id, company_id, email, code, role, invited_by, expires_at) values
        ('${INV_A}','${C}','a547@example.test','c547a','CEO','${ADM}', now() + interval '7 days'),
        ('${INV_M}','${C}','m547@example.test','c547m','Member','${MEM}', now() + interval '7 days'),
        ('${INV_X}','${C}','x547@example.test','c547x','Member','${ADM}', now() - interval '1 day')`);
      await c.query(`insert into team_members (id, company_id, name) values ('${TM}','${C}','Demo member')`);
      await c.query(`set local session_replication_role = origin`);
      const refused = async (sql) => {
        await c.query("savepoint k");
        try { const r = await c.query(sql); await c.query("release savepoint k"); return r.rowCount === 0; } catch { await c.query("rollback to savepoint k"); return true; }
      };
      const as = (who) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [who, JSON.stringify({ sub: who, role: "authenticated", aal: "aal2" })]);
      const revoke = (inv) => `update team_invitations set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'claim' where id = '${inv}'`;
      await c.query(`grant select, insert, update, delete on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await as(MEM);
      must(await refused(revoke(INV_A)), "a teammate cancelled an admin's live invitation");
      must(await refused(`delete from team_invitations where id = '${INV_A}'`), "a teammate deleted an admin's invitation");
      must(await refused(`delete from team_members where id = '${TM}'`), "a teammate deleted a team-member row");
      // The paths the app uses stay open, so each refusal above is the new rule and not a broken table.
      must(!(await refused(revoke(INV_M))), "a teammate couldn't cancel their own invitation");
      must(!(await refused(revoke(INV_X))), "a teammate couldn't retire an expired invitation before re-inviting");
      await as(ADM);
      must(!(await refused(`delete from team_members where id = '${TM}'`)), "an admin couldn't delete a team-member row");
      must(!(await refused(`delete from team_invitations where id = '${INV_A}'`)), "an admin couldn't delete an invitation");
      await c.query(`reset role`);
    })
  );

  // The standing half of 0544: a NEW insert policy on a table with an author-type column must bind it to the caller, or
  // be listed here with its reason. Without this, the next table repeats the gap and every check stays green.
  results.push(
    await claim(c, "every insert policy on a table with an author column binds it to the caller, or is listed with its reason", async () => {
      const LISTED = {
        "fin_roles.user_id": "names the person given the role, not its author",
        "task_participants.user_id": "names the person added to the task, not its author",
        "smoke_test_versions.created_by": "written only by internal maintenance scripts, never the product",
      };
      const COLS = ["author_id", "actor_id", "created_by", "user_id", "sender_id", "posted_by", "captured_by", "entered_by", "uploader_id"];
      const rows = (await c.query(
        `select p.tablename, col.column_name
           from pg_policies p
           join information_schema.columns col on col.table_schema = 'public' and col.table_name = p.tablename and col.column_name = any($1)
          where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and p.cmd in ('INSERT', 'ALL')
            and coalesce(p.with_check, p.qual, '') !~ 'auth\\.uid\\(\\)'
            and not exists (
              select 1 from pg_policies r
               where r.schemaname = 'public' and r.tablename = p.tablename and r.permissive = 'RESTRICTIVE'
                 and r.cmd in ('INSERT', 'ALL') and coalesce(r.with_check, r.qual, '') ~ ('\\m' || col.column_name || '\\M.*auth\\.uid\\(\\)'))
          group by 1, 2 order by 1, 2`,
        [COLS],
      )).rows.map((r) => `${r.tablename}.${r.column_name}`);
      const unlisted = rows.filter((k) => !LISTED[k]);
      must(unlisted.length === 0, `an insert policy leaves the author unchecked: ${unlisted.join(", ")}`);
      const stale = Object.keys(LISTED).filter((k) => !rows.includes(k));
      must(stale.length === 0, `listed but now bound or gone (remove from the list): ${stale.join(", ")}`);
    })
  );

  // ── CLAIM — profit figures leave out the year-end closing entry (0571) ──────────────────────────────────────────────
  results.push(
    await claim(c, "Year-end close (0571): closing a year leaves its income statement, the runway burn and the KPIs as they were, and the balance sheet still ties", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000c10${n}`;
      const [C, CTRL, P1, P2, A1000, A3000, A4000, E1, E2] = ["01", "02", "03", "04", "05", "06", "07", "08", "09"].map(id);
      const { y, today, inRunway } = (await c.query(
        `select extract(year from current_date)::int y, current_date::text today,
                (make_date(extract(year from current_date)::int - 1, 12, 31) >= current_date - interval '3 months') "inRunway"`)).rows[0];
      const lastDec31 = `${y - 1}-12-31`;
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim close')`);
      await c.query(`insert into auth.users (id) values ('${CTRL}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${CTRL}','${C}','Member','active')`);
      await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${CTRL}','controller')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values
        ('${P1}','${C}','${y - 1}','${y - 1}-01-01','${lastDec31}','open'),('${P2}','${C}','${y}','${y}-01-01','${y}-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A1000}','${C}','1000','Cash','asset','debit'),('${A3000}','${C}','3000','Retained Earnings','equity','credit'),
        ('${A4000}','${C}','4000','Sales','revenue','credit')`);
      // Last year: a 500 sale on Dec 31. This year: a 1000 sale today. Both inside the KPIs' trailing 12 months.
      for (const [E, d, P, amt] of [[E1, lastDec31, P1, 500], [E2, today, P2, 1000]]) {
        await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by, posted_at)
          values ('${E}','${C}','${d}','${P}','Sale','posted','manual','${CTRL}',now())`);
        await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit, credit, currency, base_debit, base_credit) values
          ('${C}','${E}',1,'${A1000}',${amt},0,'USD',${amt},0),('${C}','${E}',2,'${A4000}',0,${amt},'USD',0,${amt})`);
      }
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [CTRL, JSON.stringify({ sub: CTRL, role: "authenticated", aal: "aal2" })]);
      await c.query(`select fin_close_year(${y - 1})`);
      await c.query(`select fin_close_year(${y})`); // dated this Dec 31: inside the runway's window from today on
      const isLast = (await c.query(`select fin_statements('${y - 1}-01-01','${lastDec31}') s`)).rows[0].s;
      const isThis = (await c.query(`select fin_statements('${y}-01-01','${y}-12-31') s`)).rows[0].s;
      const rw = (await c.query(`select fin_runway() r`)).rows[0].r;
      const kp = (await c.query(`select revenue from fin_kpis where company_id = '${C}'`)).rows[0];
      const wantBurn = -(1000 + (inRunway ? 500 : 0)) / 3;
      const bs = isThis.balance_sheet;
      must(Number(isLast.income_statement.net_income) === 500, "last year's income statement lost its profit after the close");
      must(Number(isThis.income_statement.net_income) === 1000, "this year's income statement lost its profit after the close");
      must(Math.abs(Number(rw.monthly_burn) - wantBurn) < 0.01, "runway burn counted a closing entry");
      must(Number(kp?.revenue) === 1500, "KPIs counted a closing entry");
      must(Number(bs.total_assets) === Number(bs.total_liabilities) + Number(bs.total_equity) + Number(bs.net_income), "balance sheet does not tie");
      must(Number(bs.total_equity) === 1500, "the closes did not move profit into Retained Earnings");
    })
  );

  // ── CLAIM — auto-match runs, stays one-to-one, and pairs charges with real claims only (0572) ─────────────────────
  results.push(
    await claim(c, "Matching (0572): bank and card auto-match run; one ledger entry is never reconciled to two bank lines; a card refund or a rejected claim is never matched", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000c20${n}`;
      const [C, U, P, A1000, A6000, BA, E1, T1, T2, K, R1, C1, C2, REP1, REP2] =
        ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim match')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
      await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${U}','controller')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','2026','2026-01-01','2026-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A1000}','${C}','1000','Cash','asset','debit'),('${A6000}','${C}','6000','Software','expense','debit')`);
      await c.query(`insert into fin_bank_accounts (id, company_id, name, gl_account_id, created_by) values ('${BA}','${C}','Checking','${A1000}','${U}')`);
      await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by, posted_at)
        values ('${E1}','${C}','2026-06-10','${P}','Software','posted','manual','${U}',now())`);
      await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit, credit, currency, base_debit, base_credit) values
        ('${C}','${E1}',1,'${A6000}',100,0,'USD',100,0),('${C}','${E1}',2,'${A1000}',0,100,'USD',0,100)`);
      // Two bank lines that both look like the one ledger entry.
      await c.query(`insert into fin_bank_transactions (id, company_id, bank_account_id, txn_date, amount, status, created_by) values
        ('${T1}','${C}','${BA}','2026-06-11',-100,'unmatched','${U}'),('${T2}','${C}','${BA}','2026-06-12',-100,'unmatched','${U}')`);
      await c.query(`insert into fin_corporate_cards (id, company_id, label, created_by) values ('${K}','${C}','Card','${U}')`);
      // A refund and a charge of the same 50, and an 80 charge whose only claim was rejected.
      await c.query(`insert into fin_card_transactions (id, company_id, card_id, txn_date, amount, status, created_by) values
        ('${R1}','${C}','${K}','2026-06-10',-50,'unmatched','${U}'),('${C1}','${C}','${K}','2026-06-10',50,'unmatched','${U}'),
        ('${C2}','${C}','${K}','2026-06-10',80,'unmatched','${U}')`);
      await c.query(`insert into fin_expense_reports (id, company_id, employee_user_id, title, status) values
        ('${REP1}','${C}','${U}','June','submitted'),('${REP2}','${C}','${U}','June rejected','rejected')`);
      await c.query(`insert into fin_expense_items (company_id, report_id, line_no, account_id, amount, tax_amount, expense_date) values
        ('${C}','${REP1}',1,'${A6000}',50,0,'2026-06-10'),('${C}','${REP2}',1,'${A6000}',80,0,'2026-06-10')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
      const bankN = (await c.query(`select fin_auto_match_bank('${BA}') n`)).rows[0].n;
      must(bankN === 1, `bank auto-match matched ${bankN} lines to one entry`);
      await c.query("savepoint m");
      let manual = null;
      try { await c.query(`select fin_match_bank_txn('${T2}','${E1}')`); } catch (e) { manual = String(e.message); }
      await c.query("rollback to savepoint m");
      must(/already reconciled/.test(manual ?? ""), `a second bank line was matched to an entry already reconciled (${manual})`);
      const cardN = (await c.query(`select fin_auto_match_card('${K}') n`)).rows[0].n;
      must(cardN === 1, `card auto-match matched ${cardN}, expected only the 50 charge`);
      const st = Object.fromEntries((await c.query(`select id::text, status from fin_card_transactions where card_id = '${K}'`)).rows.map((r) => [r.id, r.status]));
      must(st[C1] === "matched" && st[R1] === "unmatched" && st[C2] === "unmatched", `card statuses wrong: ${JSON.stringify(st)}`);
      await c.query(`reset role`);
      await c.query("savepoint d");
      let dup = null;
      try { await c.query(`insert into fin_reconciliation_matches (company_id, bank_transaction_id, entry_id) values ('${C}','${T2}','${E1}')`); } catch (e) { dup = String(e.message); }
      await c.query("rollback to savepoint d");
      must(/duplicate key|unique/.test(dup ?? ""), `the database let one entry be reconciled twice (${dup})`);
    })
  );

  // ── CLAIM — tax nets credit notes, the forecast counts each bill once, drafts are not cash (0573) ─────────────────
  results.push(
    await claim(c, "Tax and forecast (0573): a credited invoice owes no output tax; two vendors' bills with one number and a part-scheduled bill all stay in the forecast; a draft entry is not today's cash", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000c30${n}`;
      const [C, U, P, A1000, A4000, A6000, CUS, TC, INV, CN, V1, V2, B1, B2, E1, E2] =
        ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim tax')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
      await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${U}','controller')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','All','2000-01-01','2099-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A1000}','${C}','1000','Cash','asset','debit'),('${A4000}','${C}','4000','Sales','revenue','credit'),('${A6000}','${C}','6000','Rent','expense','debit')`);
      // An invoice with 100 of tax, then fully credited.
      await c.query(`insert into fin_customers (id, company_id, name) values ('${CUS}','${C}','Customer')`);
      await c.query(`insert into fin_tax_codes (id, company_id, code, name, jurisdiction, rate_pct, kind, direction) values ('${TC}','${C}','CA','CA sales','CA',10,'sales','output')`);
      await c.query(`insert into fin_invoices (id, company_id, customer_id, invoice_number, invoice_date, currency, status) values ('${INV}','${C}','${CUS}','I-1','2026-03-01','USD','sent')`);
      await c.query(`insert into fin_invoice_lines (company_id, invoice_id, line_no, revenue_account_id, amount, tax_amount, tax_code_id) values ('${C}','${INV}',1,'${A4000}',1000,100,'${TC}')`);
      await c.query(`insert into fin_credit_notes (id, company_id, customer_id, invoice_id, credit_number, credit_date, status) values ('${CN}','${C}','${CUS}','${INV}','CN-1','2026-03-05','issued')`);
      await c.query(`insert into fin_credit_note_lines (company_id, credit_note_id, line_no, amount, tax_amount) values ('${C}','${CN}',1,1000,100)`);
      // Two vendors' bills that share a number; a part payment scheduled on one of them.
      await c.query(`insert into fin_vendors (id, company_id, name) values ('${V1}','${C}','Vendor one'),('${V2}','${C}','Vendor two')`);
      await c.query(`insert into fin_bills (id, company_id, vendor_id, bill_number, bill_date, currency, status) values
        ('${B1}','${C}','${V1}','INV-001',current_date,'USD','approved'),('${B2}','${C}','${V2}','INV-001',current_date,'USD','approved')`);
      await c.query(`insert into fin_bill_lines (company_id, bill_id, line_no, account_id, amount) values ('${C}','${B1}',1,'${A6000}',1000),('${C}','${B2}',1,'${A6000}',500)`);
      await c.query(`insert into fin_payment_schedules (company_id, bill_id, scheduled_date, amount, status, created_by) values ('${C}','${B1}',current_date + 5,200,'scheduled','${U}')`);
      // 300 of posted cash and a 999 draft that is not cash yet.
      for (const [E, st, amt] of [[E1, "posted", 300], [E2, "draft", 999]]) {
        await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by)
          values ('${E}','${C}',current_date,'${P}','Cash','${st}','manual','${U}')`);
        await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit, credit, currency, base_debit, base_credit) values
          ('${C}','${E}',1,'${A1000}',${amt},0,'USD',${amt},0),('${C}','${E}',2,'${A4000}',0,${amt},'USD',0,${amt})`);
      }
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
      const tax = (await c.query(`select fin_tax_report('2026-01-01','2026-12-31') t`)).rows[0].t;
      must(Number(tax.total_output) === 0, `a fully credited invoice still reports output tax of ${tax.total_output}`);
      const out = Number((await c.query(`select coalesce(sum(amount),0) n from fin_cash_commitments_net where company_id = '${C}' and direction = 'outflow'`)).rows[0].n);
      must(out === 1500, `the forecast counts ${out} of outflow; expected 800 left on one bill + 500 on the other + 200 scheduled`);
      const cash = Number((await c.query(`select cash_now from fin_cash_today where company_id = '${C}'`)).rows[0].cash_now);
      must(cash === 300, `today's cash is ${cash}; a draft entry was counted`);
    })
  );

  // ── CLAIM — a client can only ignore an imported line, and cash has one definition (0574/0575) ──────────────────
  results.push(
    await claim(c, "Statement lines and cash (0574/0575): a client can't change an imported line's amount or date or mark it matched, can ignore and restore it; the dashboard, runway and KPIs show the same cash", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000c40${n}`;
      const [C, U, P, A1000, A6000, BA, E1, T1, A1010, E2] = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim lines')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
      await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${U}','accountant')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','2026','2026-01-01','2026-12-31','open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A1000}','${C}','1000','Cash','asset','debit'),('${A6000}','${C}','6000','Software','expense','debit'),
        ('${A1010}','${C}','1010','Petty Cash','asset','debit')`);
      // 50 moved into a petty-cash account that is not a bank account: one definition of cash must decide it everywhere.
      await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by, posted_at)
        values ('${E2}','${C}','2026-06-10','${P}','Petty','posted','manual','${U}',now())`);
      await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit, credit, currency, base_debit, base_credit) values
        ('${C}','${E2}',1,'${A1010}',50,0,'USD',50,0),('${C}','${E2}',2,'${A6000}',0,50,'USD',0,50)`);
      await c.query(`insert into fin_bank_accounts (id, company_id, name, gl_account_id, created_by) values ('${BA}','${C}','Checking','${A1000}','${U}')`);
      await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by, posted_at)
        values ('${E1}','${C}','2026-06-10','${P}','Software','posted','manual','${U}',now())`);
      await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit, credit, currency, base_debit, base_credit) values
        ('${C}','${E1}',1,'${A6000}',100,0,'USD',100,0),('${C}','${E1}',2,'${A1000}',0,100,'USD',0,100)`);
      await c.query(`insert into fin_bank_transactions (id, company_id, bank_account_id, txn_date, amount, status, created_by) values
        ('${T1}','${C}','${BA}','2026-06-11',-100,'unmatched','${U}')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant select, update on fin_bank_transactions to authenticated`);
      await c.query(`grant select on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
      const run = async (sql) => {
        await c.query("savepoint g");
        try { const r = await c.query(sql); await c.query("release savepoint g"); return { n: r.rowCount, e: null }; }
        catch (e) { await c.query("rollback to savepoint g"); return { n: 0, e: String(e.message) }; }
      };
      const upd = (set) => run(`update fin_bank_transactions set ${set} where id = '${T1}'`);
      must((await upd("amount = -1")).e !== null, "a client changed an imported line's amount");
      must((await upd("txn_date = '2026-01-01'")).e !== null, "a client changed an imported line's date");
      must((await upd("status = 'matched'")).e !== null, "a client marked a line matched with no match row");
      must((await upd("status = 'ignored'")).n === 1, "a client could not ignore an unmatched line");
      must((await upd("status = 'unmatched'")).n === 1, "a client could not bring an ignored line back");
      const m = await run(`select fin_match_bank_txn('${T1}','${E1}')`);
      must(m.e === null, `reconciliation could not match the line (${m.e})`);
      must((await upd("status = 'unmatched'")).e !== null, "a client unmatched a reconciled line");
      const dash = Number((await c.query(`select (fin_dashboard_summary() ->> 'cash_on_hand') v`)).rows[0].v);
      const kpi = Number((await c.query(`select cash_balance from fin_kpis where company_id = '${C}'`)).rows[0]?.cash_balance ?? NaN);
      const run_ = Number((await c.query(`select (fin_runway() ->> 'cash_on_hand') v`)).rows[0].v);
      must(dash === kpi && run_ === kpi, `cash differs across the dashboard (${dash}), runway (${run_}) and KPIs (${kpi})`);
    })
  );

  // ── CLAIM — a report schedule keeps its day and catches up in one step (0576) ─────────────────────────────────────
  results.push(
    await claim(c, "Report schedules (0576): a monthly schedule on the 31st comes back to the 31st after February, and one that fell behind moves past today in one delivery", async () => {
      const id = (n) => `fa000000-0000-4000-8000-0000000c50${n}`;
      const [C, U, R, S1, S2, R2] = ["01", "02", "03", "04", "05", "06"].map(id);
      const y = (await c.query(`select extract(year from current_date)::int + 2 y`)).rows[0].y;
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}','Claim schedules')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
      await c.query(`insert into fin_report_definitions (id, company_id, name, created_by) values ('${R}','${C}','Spend','${U}'),('${R2}','${C}','Spend 2','${U}')`);
      await c.query(`set local session_replication_role = origin`);
      // A monthly schedule on the 31st, and a weekly one that fell 40 days behind.
      await c.query(`insert into fin_report_schedules (id, company_id, report_id, recipient_id, cadence, next_run_on, created_by) values
        ('${S1}','${C}','${R}','${U}','monthly','${y}-01-31','${U}'),('${S2}','${C}','${R2}','${U}','weekly',current_date - 40,'${U}')`);
      const next = async (s) => (await c.query(`select next_run_on::text d from fin_report_schedules where id = '${s}'`)).rows[0].d;
      await c.query(`select fin_record_report_delivery('${S1}', 'sent')`);
      const feb = await next(S1);
      await c.query(`select fin_record_report_delivery('${S1}', 'sent')`);
      const mar = await next(S1);
      must(feb.startsWith(`${y}-02-2`), `after Jan 31 the schedule moved to ${feb}`);
      must(mar === `${y}-03-31`, `a schedule set for the 31st drifted to ${mar} after February`);
      await c.query(`select fin_record_report_delivery('${S2}', 'sent')`);
      const w = (await c.query(`select next_run_on > current_date and next_run_on <= current_date + 7 ok, next_run_on::text d from fin_report_schedules where id = '${S2}'`)).rows[0];
      must(w.ok, `a schedule 40 days behind moved only to ${w.d}, so it would send again tomorrow`);
    })
  );

  // ── CLAIM — a delegate's ceiling is the delegator's; PO approval has a ceiling; only a CFO locks a period (0577) ──
  results.push(
    await claim(c, "Approval authority (0577): an accountant delegated a 50 ceiling can't approve a 5000 bill, an approver can't commit a PO above their limit, and a member with no finance role can't lock a period", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c77${n}`;
    const [C, CTRL, APPR, ACC, MAKER, MEMBER, P, VEN, BILL, A2000, A6000, PO, PC] = ["01","02","03","04","05","06","07","08","09","10","11","12","13"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim authority')`);
    await c.query(`insert into auth.users (id) values ('${CTRL}'),('${APPR}'),('${ACC}'),('${MAKER}'),('${MEMBER}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${CTRL}','${C}','Member','active'),('${APPR}','${C}','Member','active'),
      ('${ACC}','${C}','Member','active'),('${MAKER}','${C}','Member','active'),('${MEMBER}','${C}','Member','active')`);
    await c.query(`insert into fin_roles (company_id, user_id, role, approval_limit) values ('${C}','${CTRL}','controller',null),
      ('${C}','${APPR}','approver',50),('${C}','${ACC}','accountant',null),('${C}','${MAKER}','accountant',null)`);
    await c.query(`insert into fin_approval_delegations (company_id, delegator_id, delegate_id, starts_on, ends_on) values ('${C}','${APPR}','${ACC}',current_date - 1,current_date + 1)`);
    await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
    await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values
      ('${P}','${C}','this year',date_trunc('year',current_date)::date,(date_trunc('year',current_date) + interval '1 year - 1 day')::date,'open'),
      ('${PC}','${C}','old year','2001-01-01','2001-12-31','closed')`);
    await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
      ('${A2000}','${C}','2000','Accounts Payable','liability','credit'),('${A6000}','${C}','6000','Software','expense','debit')`);
    await c.query(`insert into fin_vendors (id, company_id, name) values ('${VEN}','${C}','Vendor')`);
    await c.query(`insert into fin_bills (id, company_id, vendor_id, bill_number, bill_date, currency, created_by) values ('${BILL}','${C}','${VEN}','B-1',current_date,'USD','${MAKER}')`);
    await c.query(`insert into fin_bill_lines (company_id, bill_id, line_no, account_id, amount) values ('${C}','${BILL}',1,'${A6000}',5000)`);
    await c.query(`insert into fin_purchase_orders (id, company_id, vendor_id, po_number, order_date, created_by) values ('${PO}','${C}','${VEN}','PO-1',current_date,'${MAKER}')`);
    await c.query(`insert into fin_po_lines (company_id, po_id, line_no, account_id, amount) values ('${C}','${PO}',1,'${A6000}',5000)`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`set local role authenticated`);
    const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
    const run = async (sql) => {
      await c.query("savepoint s");
      try { const r = await c.query(sql); await c.query("release savepoint s"); return { e: null, r }; } catch (e) { await c.query("rollback to savepoint s"); return { e: String(e?.message ?? e) }; }
    };
    await as(ACC);
    const del = await run(`select fin_approve_bill('${BILL}')`);
    must(/Approval limit exceeded/.test(del.e ?? ""), `an accountant delegated a 50 ceiling approved a 5000 bill: ${del.e}`);
    await as(APPR);
    const po = await run(`select fin_approve_po('${PO}')`);
    must(/Approval limit exceeded/.test(po.e ?? ""), `an approver with a 50 ceiling approved a 5000 PO: ${po.e}`);
    await as(MEMBER);
    const lk = await run(`select fin_lock_period('${PC}')`);
    must(/CFO/.test(lk.e ?? ""), `a member with no finance role locked a period: ${lk.e}`);
    await as(CTRL);
    must((await run(`select fin_approve_po('${PO}')`)).e === null, "a controller couldn't approve the PO");
    await c.query(`reset role`);
    const st = (await c.query(`select (select status from fin_purchase_orders where id='${PO}') po, (select status from fin_periods where id='${PC}') p`)).rows[0];
    must(st.po === "approved" && st.p === "closed", `unexpected end state ${JSON.stringify(st)}`);
    })
  );

  // ── CLAIM — no overhead posted is zero overhead, and revenue in a month without direct cost still counts (0578) ──
  results.push(
    await claim(c, "Project profit (0578): a month with no overhead posted allocates zero, not unknown, and a retainer billed in a month without direct cost reaches the customer's revenue and net profit", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c78${n}`;
    const [C, U, P, CUS, PRJ, A1000, A4000, A5000, E1, E2] = ["01","02","03","04","05","06","07","08","09","10"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim overhead')`);
    await c.query(`insert into auth.users (id) values ('${U}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
    await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${U}','controller')`);
    await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
    await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','2026','2026-01-01','2026-12-31','open')`);
    await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance, cost_type) values
      ('${A1000}','${C}','1000','Cash','asset','debit','none'),('${A4000}','${C}','4000','Retainers','revenue','credit','none'),
      ('${A5000}','${C}','5000','Contractors','expense','debit','direct')`);
    await c.query(`insert into fin_customers (id, company_id, name) values ('${CUS}','${C}','Client')`);
    await c.query(`insert into fin_projects (id, company_id, code, name, customer_id) values ('${PRJ}','${C}','P1','Project','${CUS}')`);
    // March: a 1000 retainer and no direct cost. April: 300 of contractor cost and no overhead posted at all.
    await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by, posted_at) values
      ('${E1}','${C}','2026-03-10','${P}','Retainer','posted','manual','${U}',now()),('${E2}','${C}','2026-04-10','${P}','Contractor','posted','manual','${U}',now())`);
    await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit, credit, currency, base_debit, base_credit, project_id) values
      ('${C}','${E1}',1,'${A1000}',1000,0,'USD',1000,0,null),('${C}','${E1}',2,'${A4000}',0,1000,'USD',0,1000,'${PRJ}'),
      ('${C}','${E2}',1,'${A5000}',300,0,'USD',300,0,'${PRJ}'),('${C}','${E2}',2,'${A1000}',0,300,'USD',0,300,null)`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`grant select on all tables in schema public to authenticated`);
    await c.query(`set local role authenticated`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
    const oh = (await c.query(`select allocated_overhead from fin_overhead_allocation where project_id = '${PRJ}'`)).rows;
    must(oh.length === 1 && oh[0].allocated_overhead !== null && Number(oh[0].allocated_overhead) === 0, `a month with no overhead posted allocated ${JSON.stringify(oh)}`);
    const cu = (await c.query(`select revenue, net_profit from fin_net_profit_by_customer where customer_id = '${CUS}'`)).rows[0];
    must(Number(cu?.revenue) === 1000, `the customer's revenue read ${cu?.revenue}, not 1000`);
    must(cu?.net_profit !== null && Number(cu?.net_profit) === 700, `the customer's net profit read ${cu?.net_profit}, not 700`);
    await c.query(`reset role`);
    })
  );

  // ── CLAIM — spend anomalies see every limit (0579) ──
  results.push(
    await claim(c, "Spend anomalies (0579): an approver opening Anomalies is checked against every limit in the company, not just their own, and never sees another company's limits", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c79${n}`;
    const [C, APPR, BIG, OUT, VEN, A6000, B1, B2, B3, X] = ["01","02","03","04","05","06","07","08","09","10"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim anomalies'),('${X}','Other')`);
    await c.query(`insert into auth.users (id) values ('${APPR}'),('${BIG}'),('${OUT}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${APPR}','${C}','Member','active'),('${BIG}','${C}','Member','active'),('${OUT}','${X}','Member','active')`);
    await c.query(`insert into fin_roles (company_id, user_id, role, approval_limit) values ('${C}','${APPR}','approver',1000),('${C}','${BIG}','approver',5000),('${X}','${OUT}','approver',3000)`);
    await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
    await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values ('${A6000}','${C}','6000','Software','expense','debit')`);
    await c.query(`insert into fin_vendors (id, company_id, name) values ('${VEN}','${C}','Vendor')`);
    // One bill just under the 5000 limit; two same-day bills each under 1000 that total 1800; one just under the other company's 3000.
    await c.query(`insert into fin_bills (id, company_id, vendor_id, bill_number, bill_date, currency, status, created_by, approved_by) values
      ('${B1}','${C}','${VEN}','B-1','2026-06-01','USD','approved','${APPR}','${BIG}'),
      ('${B2}','${C}','${VEN}','B-2','2026-06-02','USD','approved','${BIG}','${APPR}'),
      ('${B3}','${C}','${VEN}','B-3','2026-06-02','USD','approved','${BIG}','${APPR}')`);
    await c.query(`insert into fin_bill_lines (company_id, bill_id, line_no, account_id, amount) values
      ('${C}','${B1}',1,'${A6000}',4900),('${C}','${B2}',1,'${A6000}',900),('${C}','${B3}',1,'${A6000}',900)`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`grant select on all tables in schema public to authenticated`);
    await c.query(`set local role authenticated`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [APPR, JSON.stringify({ sub: APPR, role: "authenticated", aal: "aal2" })]);
    const tg = (await c.query(`select bill_id, approval_limit from fin_anomaly_threshold_gaming`)).rows;
    must(tg.length === 1 && tg[0].bill_id === B1 && Number(tg[0].approval_limit) === 5000, `an approver's threshold check saw ${JSON.stringify(tg)}`);
    const sb = (await c.query(`select bill_count, lowest_limit from fin_anomaly_split_bills`)).rows;
    must(sb.length === 1 && Number(sb[0].bill_count) === 2, `an approver's split-bill check saw ${JSON.stringify(sb)}`);
    const lims = (await c.query(`select approval_limit from fin_company_approval_limits() order by 1`)).rows.map((r) => Number(r.approval_limit));
    must(JSON.stringify(lims) === "[1000,5000]", `the helper returned ${JSON.stringify(lims)} (another company's limit must never appear)`);
    await c.query(`reset role`);
    })
  );

  // ── CLAIM — a period's dates can't strand its entries (0580) ──
  results.push(
    await claim(c, "Period dates (0580): an open period's start can't move past an entry already dated in it, and widening it still works", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c80${n}`;
    const [C, U, P, A1, E1] = ["01","02","03","04","06"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim period dates')`);
    await c.query(`insert into auth.users (id) values ('${U}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
    await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}','${C}','Nov','2026-11-01','2026-11-30','open')`);
    await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, status, source, created_by, posted_at) values ('${E1}','${C}','2026-11-05','${P}','Sale','posted','manual','${U}',now())`);
    await c.query(`set local session_replication_role = origin`);
    await c.query("savepoint pd");
    let e1 = null;
    try { await c.query(`update fin_periods set start_date = '2026-11-10' where id = '${P}'`); } catch (e) { e1 = e.message; }
    await c.query("rollback to savepoint pd");
    must(/fall outside/.test(e1 ?? ""), `moving the period start past an entry dated in it was allowed: ${e1}`);
    const ok = await c.query(`update fin_periods set end_date = '2026-12-05' where id = '${P}'`);
    must(ok.rowCount === 1, "widening the period around its entries was refused");
    })
  );

  // ── CLAIM — an admin's delegation lends real authority (0581) ──
  results.push(
    await claim(c, "Admin delegation (0581): a CEO with no finance role row can delegate and the delegate can approve, and a delegation to someone outside the company is refused", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c81${n}`;
    const [C, X, CEO, ACC, MAKER, OUT, P, VEN, BILL, A2000, A6000] = ["01","02","03","04","05","06","07","08","09","10","11"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim admin delegation'),('${X}','Elsewhere')`);
    await c.query(`insert into auth.users (id) values ('${CEO}'),('${ACC}'),('${MAKER}'),('${OUT}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${CEO}','${C}','CEO','active'),('${ACC}','${C}','Member','active'),
      ('${MAKER}','${C}','Member','active'),('${OUT}','${X}','Member','active')`);
    await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${ACC}','accountant'),('${C}','${MAKER}','accountant')`);
    await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}','USD')`);
    await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values
      ('${P}','${C}','this year',date_trunc('year',current_date)::date,(date_trunc('year',current_date) + interval '1 year - 1 day')::date,'open')`);
    await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
      ('${A2000}','${C}','2000','Accounts Payable','liability','credit'),('${A6000}','${C}','6000','Software','expense','debit')`);
    await c.query(`insert into fin_vendors (id, company_id, name) values ('${VEN}','${C}','Vendor')`);
    await c.query(`insert into fin_bills (id, company_id, vendor_id, bill_number, bill_date, currency, created_by) values ('${BILL}','${C}','${VEN}','B-1',current_date,'USD','${MAKER}')`);
    await c.query(`insert into fin_bill_lines (company_id, bill_id, line_no, account_id, amount) values ('${C}','${BILL}',1,'${A6000}',5000)`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`set local role authenticated`);
    const as = (u) => c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [u, JSON.stringify({ sub: u, role: "authenticated", aal: "aal2" })]);
    const run = async (sql) => {
      await c.query("savepoint s");
      try { const r = await c.query(sql); await c.query("release savepoint s"); return { e: null, r }; } catch (e) { await c.query("rollback to savepoint s"); return { e: String(e?.message ?? e) }; }
    };
    await as(CEO);
    const out = await run(`select fin_delegate_approval('${OUT}', current_date, current_date + 7)`);
    must(/in your company/.test(out.e ?? ""), `a delegation to someone outside the company was accepted: ${out.e}`);
    const d = await run(`select fin_delegate_approval('${ACC}', current_date, current_date + 7)`);
    must(d.e === null, `the CEO couldn't delegate: ${d.e}`);
    await as(ACC);
    const ok = await run(`select fin_approve_bill('${BILL}')`);
    must(ok.e === null, `the CEO's delegate couldn't approve a bill: ${ok.e}`);
    await c.query(`reset role`);
    })
  );

  // ── CLAIM — the integrity check covers every posted document, not bills only (0582) ──
  results.push(
    await claim(c, "Integrity check (0582): a sent invoice whose ledger entry is missing fails the posted-documents check instead of passing it", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c82${n}`;
    const [C, U, CUS, INV] = ["01","02","03","04"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim integrity')`);
    await c.query(`insert into auth.users (id) values ('${U}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
    await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${U}','controller')`);
    await c.query(`insert into fin_customers (id, company_id, name) values ('${CUS}','${C}','Client')`);
    // A sent invoice whose ledger entry is missing.
    await c.query(`insert into fin_invoices (id, company_id, customer_id, invoice_number, invoice_date, status) values ('${INV}','${C}','${CUS}','INV-1','2026-06-01','sent')`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`set local role authenticated`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
    const r = (await c.query(`select passed, detail from fin_integrity_check() where check_name = 'Posted documents have their ledger entries'`)).rows[0];
    must(r && r.passed === false && /1 invoices/.test(r.detail), `a sent invoice with no ledger entry passed the integrity check: ${JSON.stringify(r)}`);
    await c.query(`reset role`);
    })
  );

  // ── CLAIM — finance dates follow the company day, not the database's UTC day (0583) ──
  results.push(
    await claim(c, "Company day (0583): an invoice due on the company's own today is not aged or dunned, in a zone whose date differs from the database's", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c83${n}`;
    const [C, U, CUS, INV, A4000, A1000] = ["01","02","03","04","05","06"].map(id);
    // A zone whose date differs from the database's UTC date right now (one of the two always does).
    const { tz, local } = (await c.query(`select case when (now() at time zone 'Pacific/Kiritimati')::date <> current_date
        then 'Pacific/Kiritimati' else 'Pacific/Pago_Pago' end tz`)).rows[0].tz
      ? (await c.query(`with z as (select case when (now() at time zone 'Pacific/Kiritimati')::date <> current_date then 'Pacific/Kiritimati' else 'Pacific/Pago_Pago' end tz)
          select tz, (now() at time zone tz)::date::text local from z`)).rows[0] : {};
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name, timezone) values ('${C}','Claim company day','${tz}')`);
    await c.query(`insert into auth.users (id) values ('${U}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
    await c.query(`insert into fin_roles (company_id, user_id, role) values ('${C}','${U}','controller')`);
    await c.query(`insert into fin_customers (id, company_id, name) values ('${CUS}','${C}','Client')`);
    await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values ('${A4000}','${C}','4000','Sales','revenue','credit'),('${A1000}','${C}','1100','AR','asset','debit')`);
    // An invoice due on the company's today: not overdue yet, whatever the UTC date says.
    await c.query(`insert into fin_invoices (id, company_id, customer_id, invoice_number, invoice_date, due_date, status) values ('${INV}','${C}','${CUS}','INV-1','${local}','${local}','sent')`);
    await c.query(`insert into fin_invoice_lines (company_id, invoice_id, line_no, revenue_account_id, amount) values ('${C}','${INV}',1,'${A4000}',100)`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`grant select on all tables in schema public to authenticated`);
    await c.query(`set local role authenticated`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
    const ag = (await c.query(`select days_overdue from fin_ar_aging where invoice_id = '${INV}'`)).rows[0];
    must(ag && Number(ag.days_overdue) <= 0, `an invoice due on the company's today (${local}, ${tz}) aged ${ag?.days_overdue} days`);
    const dw = (await c.query(`select count(*)::int n from fin_dunning_worklist where invoice_id = '${INV}'`)).rows[0].n;
    must(dw === 0, `an invoice due on the company's today is on the dunning worklist`);
    await c.query(`reset role`);
    })
  );

  // ── CLAIM — a task the server writes (a pipeline agent's to-do) records its history instead of being refused (0584) ──
  results.push(
    await claim(c, "Task history (0584): a service-role task insert records task.created for the task's company; a signed-in insert still credits the user", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c84${n}`;
    const [C, U, T1, T2] = ["01","02","03","04"].map(id);
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name) values ('${C}','Claim task events')`);
    await c.query(`insert into auth.users (id) values ('${U}')`);
    await c.query(`insert into profiles (id, company_id, role, status) values ('${U}','${C}','Member','active')`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`grant usage on schema public, auth to service_role, authenticated`);
    await c.query(`grant all on all tables in schema public to service_role, authenticated`);
    await c.query(`grant execute on all functions in schema public to service_role, authenticated`);
    await c.query(`set local role service_role`);
    await c.query(`insert into tasks (id, company_id, title, status, priority) values ('${T1}','${C}','Agent to-do','To Do','Medium')`);
    await c.query(`reset role`);
    const ev = (await c.query(`select company_id::text co, actor from events where subject = 'task:${T1}' and kind = 'task.created'`)).rows;
    must(ev.length === 1 && ev[0].co === C && ev[0].actor === null, `server insert recorded ${JSON.stringify(ev)}`);
    await c.query(`set local role authenticated`);
    await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
    await c.query(`insert into tasks (id, company_id, title, status, priority) values ('${T2}','${C}','My to-do','To Do','Medium')`);
    await c.query(`reset role`);
    const mine = (await c.query(`select actor::text from events where subject = 'task:${T2}' and kind = 'task.created'`)).rows;
    must(mine.length === 1 && mine[0].actor === U, `signed-in insert recorded ${JSON.stringify(mine)}`);
    })
  );

  // ── CLAIM — a task slips by its company's day, and a deleted task never slips (0585) ──
  results.push(
    await claim(c, "Task slip (0585): the sweep uses the company's day and skips deleted tasks", async () => {
    const id = (n) => `fa000000-0000-4000-8000-0000000c85${n}`;
    const [C, DUE_TODAY, DELETED, LATE] = ["01","02","03","04"].map(id);
    // UTC-12: its date is behind the database's UTC date for half of every day, which is when the old sweep slipped
    // a task due on the company's today. The deleted and late halves hold at any hour.
    const tz = "Etc/GMT+12";
    const local = (await c.query(`select (now() at time zone '${tz}')::date::text d`)).rows[0].d;
    await c.query(`set local session_replication_role = replica`);
    await c.query(`insert into companies (id, name, timezone) values ('${C}','Claim task slip','${tz}')`);
    await c.query(`insert into tasks (id, company_id, title, status, priority, due_date, deleted_at) values
      ('${DUE_TODAY}','${C}','Due today','To Do','Medium','${local}', null),
      ('${DELETED}','${C}','Deleted','To Do','Medium',date '${local}' - 3, now()),
      ('${LATE}','${C}','Late','To Do','Medium',date '${local}' - 3, null)`);
    await c.query(`set local session_replication_role = origin`);
    await c.query(`select run_task_overrun_sweep(5000)`);
    const rows = (await c.query(`select subject, (payload->>'days_overdue')::int d from events where kind = 'task.overran_due_date' and company_id = '${C}'`)).rows;
    const subj = rows.map((r) => r.subject);
    must(!subj.includes(`task:${DUE_TODAY}`), `a task due on the company's today (${local}) slipped`);
    must(!subj.includes(`task:${DELETED}`), "a deleted task slipped");
    must(subj.includes(`task:${LATE}`) && rows.find((r) => r.subject === `task:${LATE}`).d === 3, `the late task: ${JSON.stringify(rows)}`);
    })
  );

  // 0586: a Remote-Sales-only owner code. Redeeming it makes the redeemer the admin and a Sales Coach admin of a new
  // company locked to Remote Sales; the same user cannot redeem a second code (0199 F0, restored here after 0207 lost it);
  // the lock column takes 'remote_sales' and nothing unknown.
  results.push(
    await claim(c, "0586: a remote_sales code creates a company locked to Remote Sales, owned by the redeemer", async () => {
      const U = "e0586000-0000-4000-8000-000000000001";
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into auth.users (id, email) values ('${U}', 'owner@harness.test')`);
      await c.query(`insert into profiles (id, company_id, role) values ('${U}', null, 'Member')`);
      await c.query(`insert into pilot_codes (code, module) values ('HRS0586', 'remote_sales'), ('HRS0587', 'remote_sales')`);
      await c.query(`set local session_replication_role = origin`);
      // Supabase's default table grants, as the other row-rule claims set them; the row rules then decide.
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select, update on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", email: "owner@harness.test" })]);
      const r = (await c.query(`select redeem_pilot_code('hrs0586', 'Remote Co', 'Owner') as j`)).rows[0].j;
      must(r.module === "remote_sales" && r.company_id, `redeem returned ${JSON.stringify(r)}`);
      await c.query("savepoint again");
      let second = null;
      try { await c.query(`select redeem_pilot_code('HRS0587', 'Second Co', null)`); } catch (e) { second = String(e.message); }
      await c.query("rollback to savepoint again");
      must(second && /already belongs to a company/.test(second), `a second code was redeemed by the same user: ${second}`);
      // The redeem route then saves the owner's time zone through the owner's own client (2026-12-24): the new admin
      // may change it under the row rules, or every code-made company would stay on UTC.
      const tz = await c.query(`update companies set timezone = 'America/Chicago' where id = $1 returning timezone`, [r.company_id]);
      must(tz.rowCount === 1 && tz.rows[0].timezone === "America/Chicago", `the new owner could not set the company time zone (rows ${tz.rowCount})`);
      await c.query(`reset role`);
      const co = (await c.query(`select access_module from companies where id = $1`, [r.company_id])).rows[0];
      must(co?.access_module === "remote_sales", `company lock is ${co?.access_module}`);
      const pr = (await c.query(`select company_id, role, sales_coach_role from profiles where id = $1`, [U])).rows[0];
      must(pr.company_id === r.company_id && pr.role === "admin" && pr.sales_coach_role === "admin", `owner profile ${JSON.stringify(pr)}`);
      const pc = (await c.query(`select redeemed_company_id, redeemed_by_email from pilot_codes where code = 'HRS0586'`)).rows[0];
      must(pc.redeemed_company_id === r.company_id && pc.redeemed_by_email === "owner@harness.test", `code not consumed: ${JSON.stringify(pc)}`);
      must((await c.query(`select 1 from pilot_codes where code = 'HRS0587' and redeemed_at is null`)).rowCount === 1, "the second code was consumed");
      const def = (await c.query(`select pg_get_functiondef('redeem_pilot_code(text,text,text)'::regprocedure) d`)).rows[0].d;
      must((def.match(/for update/gi) ?? []).length === 2 && /Provisioning failed/.test(def), "redeem_pilot_code lacks the profile lock or the care plan check");
      await c.query("savepoint bad");
      let bad = false;
      try { await c.query(`update companies set access_module = 'bogus' where id = $1`, [r.company_id]); } catch { bad = true; }
      await c.query("rollback to savepoint bad");
      must(bad, "access_module took an unknown module");
    })
  );

  // 0587: a company time zone must be a named zone Postgres knows, for every writer. A rejected zone would make
  // fin_company_today raise for that company; an offset would be read with its sign flipped.
  results.push(
    await claim(c, "0587: a company time zone Postgres cannot use is refused on insert and update, by any writer", async () => {
      const C = "e0587000-0000-4000-8000-000000000001";
      const refused = async (sql, params) => {
        await c.query("savepoint tz");
        let err = null;
        try { await c.query(sql, params); } catch (e) { err = e; }
        await c.query("rollback to savepoint tz");
        // The code is what the settings routes branch on (isRefusedTimezone), so it is checked with the message.
        return !!err && err.code === "22023" && /^Not a valid time zone/.test(String(err.message));
      };
      await c.query(`insert into companies (id, name) values ('${C}', 'Claim tz')`);
      must((await c.query(`select timezone from companies where id = '${C}'`)).rows[0].timezone === "UTC", "the default is not UTC");
      for (const tz of ["America/Chicago", "Etc/GMT+12", "Asia/Hong_Kong", "UTC"]) {
        const r = await c.query(`update companies set timezone = $1 where id = '${C}' returning timezone`, [tz]);
        must(r.rows[0]?.timezone === tz, `a named zone was refused: ${tz}`);
      }
      // Case is ignored, as AT TIME ZONE ignores it, and the zone list's own spelling is stored.
      for (const [given, stored] of [["america/chicago", "America/Chicago"], ["ASIA/HONG_KONG", "Asia/Hong_Kong"], ["utc", "UTC"]]) {
        const r = await c.query(`update companies set timezone = $1 where id = '${C}' returning timezone`, [given]);
        must(r.rows[0]?.timezone === stored, `${given} was stored as ${r.rows[0]?.timezone}`);
      }
      const ins = await c.query(`insert into companies (name, timezone) values ('Claim tz lower', 'europe/berlin') returning timezone`);
      must(ins.rows[0].timezone === "Europe/Berlin", `insert stored ${ins.rows[0].timezone}`);
      // Factory and the posix/ and right/ copies are listed by Postgres but unknown to Intl, so the app would read UTC.
      for (const tz of ["Not/AZone", "+05:30", "UTC+8", "", "A".repeat(81), "Factory", "posix/America/New_York", "right/UTC"]) {
        must(await refused(`update companies set timezone = $1 where id = '${C}'`, [tz]), `update took ${JSON.stringify(tz)}`);
      }
      must(await refused(`insert into companies (name, timezone) values ('Claim tz bad', $1)`, ["Mars/Olympus"]), "insert took an unknown zone");
      // The trigger has no role branch, so a signed-in admin meets the same rule (the 0586 claim writes as one).
      // An unrelated edit does not re-judge a stored zone (set one the trigger would refuse, with triggers off).
      await c.query(`set local session_replication_role = replica`);
      await c.query(`update companies set timezone = 'Old/Zone' where id = '${C}'`);
      await c.query(`set local session_replication_role = origin`);
      const ok = await c.query(`update companies set name = 'Claim tz renamed' where id = '${C}' returning name`);
      must(ok.rowCount === 1, "an edit that left the zone alone was refused");
      // The schedule route always writes the zone with the workweek: the same value fires the trigger, which must pass.
      const same = await c.query(`update companies set timezone = timezone, name = 'Claim tz again' where id = '${C}' returning timezone`);
      must(same.rowCount === 1 && same.rows[0].timezone === "Old/Zone", "rewriting the stored zone unchanged was refused");
      const def = (await c.query(`select pg_get_triggerdef(oid) d from pg_trigger where tgname = 'companies_check_timezone'`)).rows[0]?.d ?? "";
      must(/BEFORE INSERT OR UPDATE OF timezone/i.test(def), `trigger is ${def}`);
      // The owner the setup wizard makes (complete_company_onboarding) may set the zone as the signed-in user, which
      // is what the wizard does next (2026-12-24), and meets the same refusal.
      const U = "e0587000-0000-4000-8000-000000000002";
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into auth.users (id, email) values ('${U}', 'wizard@harness.test')`);
      await c.query(`insert into profiles (id, company_id, role) values ('${U}', null, 'Member')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select, update on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", email: "wizard@harness.test" })]);
      const co = (await c.query(`select complete_company_onboarding('Wizard Co', 'Technology', '1-10', 'Growth', '[]'::jsonb, 'Owner') id`)).rows[0].id;
      must(co, "the setup function returned no company");
      const set = await c.query(`update companies set timezone = 'America/Chicago' where id = $1 returning timezone`, [co]);
      must(set.rowCount === 1 && set.rows[0].timezone === "America/Chicago", `the wizard owner could not set the zone (rows ${set.rowCount})`);
      must(await refused(`update companies set timezone = $1 where id = $2`, ["+05:30", co]), "the wizard owner stored an offset");
      await c.query(`reset role`);
    })
  );

  // 0588: a company's first inventory item creates the accounts the movements post to, so the first Receive posts
  // instead of failing inside the journal; COGS becomes a variable cost then and only then; and an item for another
  // company is refused and seeds nothing there.
  results.push(
    await claim(c, "0588: the first inventory item seeds the inventory accounts and the first receipt posts", async () => {
      const id = (n) => `e0588000-0000-4000-8000-0000000000${n}`;
      const [C, U, P, A2000, A5000, C2] = ["01", "02", "03", "04", "05", "06"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}', 'Claim inventory'), ('${C2}', 'Claim other company')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}', '${C}', 'CEO', 'active')`);
      await c.query(`insert into fin_settings (company_id, base_currency) values ('${C}', 'USD')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P}', '${C}', 'All', '2000-01-01', '2099-12-31', 'open')`);
      // The chart already holds 2000 and its own 5000, as the production finance company's does.
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values
        ('${A2000}', '${C}', '2000', 'Accounts Payable', 'liability', 'credit'), ('${A5000}', '${C}', '5000', 'COGS', 'expense', 'debit')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select, insert, update on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
      await c.query("savepoint othercompany");
      let other = null;
      try { await c.query(`insert into fin_inventory_items (company_id, sku, name) values ('${C2}', 'X', 'Other company')`); } catch (e) { other = String(e.message); }
      await c.query("rollback to savepoint othercompany");
      must(other !== null && /row-level security/.test(other), `an item for another company was not refused by the row rule (${other})`);
      const item = (await c.query(`insert into fin_inventory_items (company_id, sku, name) values ('${C}', 'W-1', 'Widget') returning id`)).rows[0].id;
      const entry = (await c.query(`select fin_receive_inventory($1, 5, 2, '${P}') e`, [item])).rows[0].e;
      must(!!entry, "the first receipt returned no entry");
      await c.query(`reset role`);
      const codes = (await c.query(`select code, count(*)::int n from fin_accounts where company_id = '${C}' and code in ('1300','5000','5900') group by code order by code`)).rows;
      must(JSON.stringify(codes) === JSON.stringify([{ code: "1300", n: 1 }, { code: "5000", n: 1 }, { code: "5900", n: 1 }]), `inventory accounts ${JSON.stringify(codes)}`);
      const cogs = async () => (await c.query(`select cost_type t from fin_accounts where company_id = '${C}' and code = '5000'`)).rows[0].t;
      must((await cogs()) === "direct", `the existing 5000 kept cost type ${await cogs()} after the first item`);
      const otherAccts = (await c.query(`select count(*)::int n from fin_accounts where company_id = '${C2}'`)).rows[0].n;
      must(otherAccts === 0, `the refused item seeded ${otherAccts} accounts in the other company`);
      // A later item leaves a deliberate reclassification alone.
      await c.query(`update fin_accounts set cost_type = 'none' where company_id = '${C}' and code = '5000'`);
      await c.query(`set local role authenticated`);
      await c.query(`insert into fin_inventory_items (company_id, sku, name) values ('${C}', 'W-2', 'Second')`);
      await c.query(`reset role`);
      must((await cogs()) === "none", "a second item changed a reclassified 5000");
      // A 5000 that already carries postings keeps its cost type, so no past report figure moves.
      const [C3, A3, P3, E3] = ["07", "08", "09", "10"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C3}', 'Claim posted cogs')`);
      await c.query(`insert into fin_periods (id, company_id, name, start_date, end_date, status) values ('${P3}', '${C3}', 'All', '2000-01-01', '2099-12-31', 'open')`);
      await c.query(`insert into fin_accounts (id, company_id, code, name, type, normal_balance) values ('${A3}', '${C3}', '5000', 'COGS', 'expense', 'debit')`);
      await c.query(`insert into fin_journal_entries (id, company_id, entry_date, period_id, description, created_by) values ('${E3}', '${C3}', '2026-01-05', '${P3}', 'c588', '${U}')`);
      await c.query(`insert into fin_journal_lines (company_id, entry_id, line_no, account_id, debit) values ('${C3}', '${E3}', 1, '${A3}', 10)`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`insert into fin_inventory_items (company_id, sku, name) values ('${C3}', 'P-1', 'Posted')`);
      const posted = (await c.query(`select code, cost_type t from fin_accounts where company_id = '${C3}' and code in ('1300', '5000') order by code`)).rows;
      must(JSON.stringify(posted) === JSON.stringify([{ code: "1300", t: "none" }, { code: "5000", t: "none" }]), `a 5000 with postings was changed: ${JSON.stringify(posted)}`);
      const q = (await c.query(`select qty_on_hand::float q from fin_inventory_items where id = $1`, [item])).rows[0].q;
      must(q === 5, `quantity on hand ${q}`);
      const def = (await c.query(`select prosecdef s from pg_proc where proname = 'fin_inventory_items_seed_accounts'`)).rows[0];
      must(def?.s === true, "the seeding trigger function is not SECURITY DEFINER");
      must(!(await c.query(`select has_function_privilege('authenticated', 'fin_inventory_items_seed_accounts()', 'execute') x`)).rows[0].x, "clients may call the seeding function");
    })
  );

  // 0589: a company that sets up finance today gets the accounts payroll and fixed assets post to, so a CFO can post a
  // payroll run and run depreciation on a company made with fin_init_company.
  results.push(
    await claim(c, "0589: a company set up today can post payroll and depreciation", async () => {
      const id = (n) => `e0589000-0000-4000-8000-0000000000${n}`;
      const [C, U, RUN, ASSET] = ["01", "02", "03", "04"].map(id);
      await c.query(`set local session_replication_role = replica`);
      await c.query(`insert into companies (id, name) values ('${C}', 'Claim set up today')`);
      await c.query(`insert into auth.users (id) values ('${U}')`);
      await c.query(`insert into profiles (id, company_id, role, status) values ('${U}', '${C}', 'CEO', 'active')`);
      await c.query(`set local session_replication_role = origin`);
      await c.query(`grant usage on schema public to authenticated`);
      await c.query(`grant select, insert, update on all tables in schema public to authenticated`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
      await c.query(`select fin_init_company('USD')`);
      await c.query(`reset role`);
      const codes = (await c.query(`select code from fin_accounts where company_id = '${C}' and code in ('1900','6500','7100','6000','6100','2300','2400','2500') order by code`)).rows.map((r) => r.code);
      must(JSON.stringify(codes) === JSON.stringify(["1900", "2300", "2400", "2500", "6000", "6100", "6500", "7100"]), `accounts after set up: ${JSON.stringify(codes)}`);
      const period = (await c.query(`select id, start_date::text s from fin_periods where company_id = '${C}'`)).rows[0];
      must(!!period, "set up made no period");
      const a1500 = (await c.query(`select id from fin_accounts where company_id = '${C}' and code = '1500'`)).rows[0].id;
      await c.query(`insert into fin_payroll_runs (id, company_id, provider, period_start, period_end, pay_date, gross, withholdings, net_pay, created_by)
        values ('${RUN}', '${C}', 'manual', '${period.s}', '${period.s}', '${period.s}', 1000, 200, 800, '${U}')`);
      await c.query(`insert into fin_fixed_assets (id, company_id, name, asset_account_id, acquired_date, cost, salvage_value, useful_life_months, created_by)
        values ('${ASSET}', '${C}', 'Laptop', '${a1500}', '${period.s}', 1200, 0, 12, '${U}')`);
      await c.query(`set local role authenticated`);
      await c.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [U, JSON.stringify({ sub: U, role: "authenticated", aal: "aal2" })]);
      const pay = (await c.query(`select fin_post_payroll_run('${RUN}', '${period.id}') e`)).rows[0].e;
      must(!!pay, "the payroll run did not post");
      const dep = (await c.query(`select fin_run_depreciation('${ASSET}', '${period.id}') e`)).rows[0].e;
      must(!!dep, "depreciation did not post");
      await c.query(`reset role`);
    })
  );

  await c.end();

  for (const r of results) {
    console.log(`  ${r.ok ? "✓" : "✗"} ${r.name}${r.ok ? "" : `\n      ${r.why}`}`);
  }

  const failed = results.filter((r) => !r.ok);
  if (failed.length === 0) {
    console.log(`\n✓ ${results.length} claim(s) checked against real Postgres.\n`);
    process.exit(0);
  }
  console.log(`\n✗ ${failed.length} of ${results.length} claim(s) failed against real Postgres.\n`);
  process.exit(1);
}

if (!existsSync(MIG_DIR) || !existsSync(SHIM)) {
  console.error("sql-harness: run from the repo root.");
  process.exit(2);
}

run().catch((e) => {
  console.error(`sql-harness: ${e?.message ?? e}`);
  process.exit(1);
});
