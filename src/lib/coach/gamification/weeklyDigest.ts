import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendTransactionalEmail } from "@/lib/care/email/outbound";
import { emailConfigured } from "@/lib/care/email/configured";
import { STRONG_SESSION_THRESHOLD, bandFor, BAND_LABEL, type PointsBand } from "./bands";
import { isAdminRole } from "@/lib/roles";
import { competitionRanks } from "./competitionRank";
import { contextsOf } from "@/lib/coach/sessionContext";
import { fetchAllPaged, fetchAllPagedIn, fetchAllPagedResult, fetchAllPagedInResult } from "@/lib/supabase/paginate";
import { claimOnce, releaseOnce } from "@/lib/coach/remote/onceClaims";

/**
 * Weekly manager digest (founder 2026-09-04) — a once-a-week email to each manager summarizing their team's last
 * 7 days: total points, strong sessions, deals, and the top performers. The COMPANION to the live NotificationBell
 * alerts (instant pings for events; this is the weekly rollup). Sent by the weekly-digest cron; content is a PURE
 * summary + a PURE template (unit-tested), so the orchestrator only does I/O.
 *
 * Reuses the same source of truth the board reads (the ledger + sold sessions), so the numbers agree; the strong
 * threshold + admin-role predicate come from the shared modules (no re-derivation).
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface WeekLedgerRow {
  agent_id: string;
  agent_name: string | null;
  points: number;
}
export interface TeamWeekSummary {
  activeReps: number;
  teamPoints: number;
  teamStrong: number;
  teamDeals: number;
  top: { agentId: string; name: string; points: number; sessions: number; strong: number; deals: number }[];
}

/** Pure: fold a week of ledger rows (+ this week's sold sessions) into the per-team summary the email renders. */
export function summarizeTeamWeek(
  rows: ReadonlyArray<WeekLedgerRow>,
  soldAgentIds: ReadonlyArray<string>,
  topN = 5,
): TeamWeekSummary {
  const byAgent = new Map<string, { name: string; points: number; sessions: number; strong: number; deals: number }>();
  const get = (id: string, name: string | null) => {
    let a = byAgent.get(id);
    if (!a) {
      a = { name: name || "A rep", points: 0, sessions: 0, strong: 0, deals: 0 };
      byAgent.set(id, a);
    } else if (name && a.name === "A rep") a.name = name;
    return a;
  };
  for (const r of rows) {
    const a = get(r.agent_id, r.agent_name);
    a.points += r.points;
    a.sessions += 1;
    if (r.points >= STRONG_SESSION_THRESHOLD) a.strong += 1;
  }
  let teamDeals = 0;
  for (const id of soldAgentIds) {
    // a deal counts toward the team even if that rep ran no scored pitch this week
    get(id, null).deals += 1;
    teamDeals += 1;
  }
  const all = [...byAgent.entries()].map(([agentId, a]) => ({ agentId, ...a }));
  const top = [...all].sort((x, y) => y.points - x.points || y.strong - x.strong).slice(0, topN);
  return {
    activeReps: all.filter((a) => a.sessions > 0 || a.deals > 0).length,
    teamPoints: all.reduce((s, a) => s + a.points, 0),
    teamStrong: all.reduce((s, a) => s + a.strong, 0),
    teamDeals,
    top,
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Pure: render the manager digest (subject + HTML + text). Inline styles + a light palette so it reads in any client. */
export function renderManagerDigestEmail(
  summary: TeamWeekSummary,
  opts: { companyName: string; weekLabel: string; boardUrl: string; managerName?: string | null },
): { subject: string; htmlBody: string; textBody: string } {
  const { companyName, weekLabel, boardUrl } = opts;
  const subject = `${companyName} — your team this week (${weekLabel})`;
  const medal = ["🥇", "🥈", "🥉"];
  // Competition ranking, the same rule the Scoreboard uses: two reps on identical points share a place, and the
  // place a tie consumed is skipped. A manager reading "🥇 Ana / 🥈 Ben" when both banked 200 is being told
  // something false about their own team, in their own inbox — the digest must not disagree with the board.
  const ranks = competitionRanks(summary.top.map((a) => ({ total_points: a.points })));
  const rowsHtml = summary.top
    .map((a, i) => {
      const place = ranks[i] ?? i + 1;
      const rank = place <= 3 ? medal[place - 1] : `${place}.`;
      const bits = [`${a.points} pts`, `${a.strong} strong`, a.deals ? `${a.deals} deal${a.deals === 1 ? "" : "s"}` : null]
        .filter(Boolean)
        .join(" · ");
      return `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #eee;font:600 15px/1.4 -apple-system,Segoe UI,sans-serif;color:#111">${rank}&nbsp;${esc(a.name)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font:400 13px/1.4 -apple-system,Segoe UI,sans-serif;color:#666">${bits}</td>
      </tr>`;
    })
    .join("");
  const stat = (n: number | string, label: string) =>
    `<td style="text-align:center;padding:12px 8px"><div style="font:800 26px/1 -apple-system,Segoe UI,sans-serif;color:#e8563a">${n}</div><div style="font:600 11px/1.4 -apple-system,Segoe UI,sans-serif;color:#888;text-transform:uppercase;letter-spacing:.06em;margin-top:4px">${label}</div></td>`;

  const htmlBody = `<!doctype html><html><body style="margin:0;background:#f5f5f7;padding:24px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
  <table role="presentation" width="540" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6e6ea">
    <tr><td style="background:#141418;padding:22px 28px">
      <div style="font:700 12px/1 -apple-system,Segoe UI,sans-serif;color:#ff7a55;letter-spacing:.18em;text-transform:uppercase">ELOSTATE · Sales Coach</div>
      <div style="font:800 22px/1.2 -apple-system,Segoe UI,sans-serif;color:#fff;margin-top:8px">Your team this week</div>
      <div style="font:400 13px/1.4 -apple-system,Segoe UI,sans-serif;color:#a6abb5;margin-top:4px">${esc(companyName)} · ${esc(weekLabel)}</div>
    </td></tr>
    <tr><td style="padding:8px 20px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        ${stat(summary.teamPoints.toLocaleString(), "Points")}
        ${stat(summary.teamStrong, "Strong sessions")}
        ${stat(summary.teamDeals, "Deals")}
      </tr></table>
    </td></tr>
    <tr><td style="padding:8px 28px 4px">
      <div style="font:700 12px/1 -apple-system,Segoe UI,sans-serif;color:#888;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Top performers</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml || `<tr><td style="padding:10px 0;font:400 14px -apple-system,Segoe UI,sans-serif;color:#888">No coached pitches this week.</td></tr>`}</table>
    </td></tr>
    <tr><td style="padding:20px 28px 28px">
      <a href="${esc(boardUrl)}" style="display:inline-block;background:#e8563a;color:#fff;text-decoration:none;font:600 14px -apple-system,Segoe UI,sans-serif;padding:11px 20px;border-radius:9px">Open the Scoreboard →</a>
      <div style="font:400 12px/1.5 -apple-system,Segoe UI,sans-serif;color:#aaa;margin-top:18px">${summary.activeReps} rep${summary.activeReps === 1 ? "" : "s"} active this week. You're getting this because you manage a Sales Coach team.</div>
    </td></tr>
  </table>
  </td></tr></table></body></html>`;

  const textLines = [
    `${companyName} — your team this week (${weekLabel})`,
    ``,
    `Points: ${summary.teamPoints}   Strong sessions: ${summary.teamStrong}   Deals: ${summary.teamDeals}`,
    ``,
    `Top performers:`,
    ...summary.top.map((a, i) => `  ${ranks[i] ?? i + 1}. ${a.name} — ${a.points} pts, ${a.strong} strong${a.deals ? `, ${a.deals} deal(s)` : ""}`),
    summary.top.length ? `` : `  (no coached pitches this week)`,
    ``,
    `Open the Scoreboard: ${boardUrl}`,
    `${summary.activeReps} rep(s) active this week.`,
  ];
  return { subject, htmlBody, textBody: textLines.join("\n") };
}

const ADMIN_ROLE_PREDICATE = (role: string | null, salesRole: string | null) =>
  isAdminRole(role) || salesRole === "admin";

export interface DigestRunResult {
  companies: number;
  managersEmailed: number;
  skippedNoActivity: number;
  skippedNoEmail: number;
  sendFailures: number;
  emailConfigured: boolean;
}

/**
 * Orchestrate the weekly manager digest: for each company with activity in the last 7 days, summarize the team and
 * email every manager. Service-role; injectable `send`/`now` for tests. Best-effort per manager (a send failure is
 * counted, never fatal for the rest).
 */
export async function runWeeklyManagerDigest(deps?: {
  admin?: SupabaseClient;
  send?: typeof sendTransactionalEmail;
  now?: number;
  appBaseUrl?: string;
}): Promise<DigestRunResult> {
  const admin = deps?.admin ?? createAdminClient();
  const send = deps?.send ?? sendTransactionalEmail;
  const now = deps?.now ?? Date.now();
  const sinceIso = new Date(now - WEEK_MS).toISOString();
  // Server-only: a plain (non-NEXT_PUBLIC_) override, defaulting to prod — never bundled into the client.
  const base = deps?.appBaseUrl ?? process.env.APP_BASE_URL ?? "https://elostate.com";
  const boardUrl = `${base.replace(/\/$/, "")}/dashboard/sales-coach/scoreboard`;
  const weekLabel = new Date(now).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const result: DigestRunResult = {
    companies: 0,
    managersEmailed: 0,
    skippedNoActivity: 0,
    skippedNoEmail: 0,
    sendFailures: 0,
    emailConfigured: emailConfigured(),
  };

  // Companies with points activity this week.
  // Paged (review 2026-12-15): this read spans EVERY company's week, and one read stops at the API's 1000 rows, so a
  // busy week would have left whole companies out of the digest and undercounted the rest.
  // A failed page throws (fetchAllPaged), so a failed read is still not a quiet week: the cron answers 500.
  const weekRows = await fetchAllPaged<{ company_id: string; agent_id: string; points: number }>(
    (from, to) =>
      admin
        .from("agent_point_ledger_by_channel")
        .select("id, company_id, agent_id, points, created_at")
        .in("channel", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
        .eq("reason", "session_score")
        .gte("created_at", sinceIso)
        .order("id")
        .range(from, to),
    { label: "digest week points" },
  );
  const byCompany = new Map<string, { agent_id: string; points: number }[]>();
  for (const r of weekRows) {
    const cid = String((r as { company_id: string }).company_id);
    if (!byCompany.has(cid)) byCompany.set(cid, []);
    byCompany.get(cid)!.push({ agent_id: String((r as { agent_id: string }).agent_id), points: Number((r as { points: number }).points) });
  }

  for (const [companyId, rows] of byCompany) {
    result.companies += 1;
    // Names for the agents in this week's rows.
    const agentIds = [...new Set(rows.map((r) => r.agent_id))];
    // 100 ids a request (2026-12-16); a failed read is logged and the digest keeps its fallback names.
    const { data: profs, error: profsErr } = await fetchAllPagedInResult<{ id: string; full_name: string | null }>(agentIds, (k, f, t) => admin.from("profiles").select("id, full_name").in("id", k).order("id").range(f, t), { label: "weekly digest names" });
    if (profsErr) console.error(`[weeklyDigest] names read failed company=${companyId}: ${profsErr.message}`);
    const nameById = new Map((profs ?? []).map((p) => [String((p as { id: string }).id), (p as { full_name: string | null }).full_name]));
    // This week's sold sessions (deals) for the company.
    // Paged for the same reason; a failed page throws, because a failed read would email managers a week with no deals.
    const sold = await fetchAllPaged<{ agent_id: string }>(
      (from, to) =>
        admin
          .from("coaching_sessions")
          .select("id, agent_id")
          .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
          .eq("company_id", companyId)
          .eq("outcome", "sold")
          .gte("created_at", sinceIso)
          .order("id")
          .range(from, to),
      { label: "digest company deals" },
    );
    const summary = summarizeTeamWeek(
      rows.map((r) => ({ agent_id: r.agent_id, agent_name: nameById.get(r.agent_id) ?? null, points: r.points })),
      sold.map((s) => String(s.agent_id)),
    );
    if (summary.activeReps === 0) {
      result.skippedNoActivity += 1;
      continue;
    }
    // Company name + managers.
    const { data: company } = await admin.from("companies").select("name").eq("id", companyId).maybeSingle();
    const companyName = (company as { name?: string } | null)?.name ?? "Your team";
    // A removed manager is no longer on the team: no team digest (review 2026-12-14; status is active|removed).
    // Paged (2026-12-16): one read stopped at 1000 people and could miss managers.
    const { data: managers, error: mgrErr } = await fetchAllPagedResult(
      (from, to) =>
        admin.from("profiles").select("id, full_name, role, sales_coach_role").eq("company_id", companyId).neq("status", "removed").order("id").range(from, to),
      { label: "weekly digest managers" },
    );
    if (mgrErr) throw new Error(`[weeklyDigest] managers read failed company=${companyId}: ${mgrErr.message}`);
    const mgrs = (managers ?? []).filter((m) =>
      ADMIN_ROLE_PREDICATE((m as { role: string | null }).role, (m as { sales_coach_role: string | null }).sales_coach_role),
    );
    const email = renderManagerDigestEmail(summary, { companyName, weekLabel, boardUrl });
    for (const m of mgrs) {
      const id = String((m as { id: string }).id);
      const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(id);
      // A failed lookup is not "no email on file" (review 2026-12-14): counted as a send failure, so the run says it fell short.
      if (userErr) {
        console.error(`[weeklyDigest] manager email lookup failed user=${id}: ${userErr.message}`);
        result.sendFailures += 1;
        continue;
      }
      const to = userRes?.user?.email;
      if (!to) {
        result.skippedNoEmail += 1;
        continue;
      }
      const sent = await send({ to, subject: email.subject, htmlBody: email.htmlBody, textBody: email.textBody, fromName: "ELOSTATE Sales Coach" });
      if (sent.ok) result.managersEmailed += 1;
      else result.sendFailures += 1;
    }
  }
  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Rep progress digest — each rep's OWN week (founder 2026-09-04, companion to the manager digest).
// ─────────────────────────────────────────────────────────────────────────────

export interface RepWeekSummary {
  points: number;
  sessions: number;
  strong: number;
  deals: number;
  avg: number;
  band: PointsBand;
  bandLabel: string;
  best: { points: number; sessionId: string | null } | null;
}

/** Pure: fold a rep's own week (their ledger rows + deal count) into their personal summary. */
export function summarizeRepWeek(
  rows: ReadonlyArray<{ points: number; session_id: string | null }>,
  dealCount: number,
): RepWeekSummary {
  const sessions = rows.length;
  const points = rows.reduce((s, r) => s + r.points, 0);
  const strong = rows.filter((r) => r.points >= STRONG_SESSION_THRESHOLD).length;
  const avg = sessions ? Math.round((points / sessions) * 10) / 10 : 0;
  const band = bandFor(avg);
  const best = sessions ? rows.reduce((b, r) => (r.points > b.points ? r : b)) : null;
  return {
    points,
    sessions,
    strong,
    deals: dealCount,
    avg,
    band,
    bandLabel: BAND_LABEL[band],
    best: best ? { points: best.points, sessionId: best.session_id } : null,
  };
}

/** Pure: render the rep's personal digest (subject + HTML + text). Motivational, light, inline-styled. */
export function renderRepDigestEmail(
  summary: RepWeekSummary,
  opts: { repName: string; weekLabel: string; arenaUrl: string; sessionBaseUrl: string },
): { subject: string; htmlBody: string; textBody: string } {
  const { repName, weekLabel, arenaUrl, sessionBaseUrl } = opts;
  const first = (repName || "there").split(/\s+/)[0] || "there";
  const subject = `Your week — ${summary.points} point${summary.points === 1 ? "" : "s"}${summary.strong ? `, ${summary.strong} strong` : ""}`;
  const stat = (n: number | string, label: string) =>
    `<td style="text-align:center;padding:12px 8px"><div style="font:800 26px/1 -apple-system,Segoe UI,sans-serif;color:#e8563a">${n}</div><div style="font:600 11px/1.4 -apple-system,Segoe UI,sans-serif;color:#888;text-transform:uppercase;letter-spacing:.06em;margin-top:4px">${label}</div></td>`;
  const bestHtml = summary.best
    ? `<tr><td style="padding:6px 28px 0;font:400 14px/1.5 -apple-system,Segoe UI,sans-serif;color:#444">Your best pitch this week scored <b style="color:#111">${summary.best.points}</b>${
        summary.best.sessionId
          ? ` — <a href="${esc(sessionBaseUrl)}/${esc(summary.best.sessionId)}/after-pitch" style="color:#e8563a;text-decoration:none">see the breakdown →</a>`
          : ""
      }</td></tr>`
    : "";
  const htmlBody = `<!doctype html><html><body style="margin:0;background:#f5f5f7;padding:24px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
  <table role="presentation" width="540" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e6e6ea">
    <tr><td style="background:#141418;padding:22px 28px">
      <div style="font:700 12px/1 -apple-system,Segoe UI,sans-serif;color:#ff7a55;letter-spacing:.18em;text-transform:uppercase">ELOSTATE · Sales Coach</div>
      <div style="font:800 22px/1.2 -apple-system,Segoe UI,sans-serif;color:#fff;margin-top:8px">Nice work this week, ${esc(first)}</div>
      <div style="font:400 13px/1.4 -apple-system,Segoe UI,sans-serif;color:#a6abb5;margin-top:4px">${esc(weekLabel)} · you're at <span style="color:#ff7a55">${esc(summary.bandLabel)}</span> this week</div>
    </td></tr>
    <tr><td style="padding:8px 20px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        ${stat(summary.points.toLocaleString(), "Points")}
        ${stat(summary.strong, "Strong sessions")}
        ${stat(summary.deals, "Deals")}
      </tr></table>
    </td></tr>
    ${bestHtml}
    <tr><td style="padding:20px 28px 28px">
      <a href="${esc(arenaUrl)}" style="display:inline-block;background:#e8563a;color:#fff;text-decoration:none;font:600 14px -apple-system,Segoe UI,sans-serif;padding:11px 20px;border-radius:9px">Open your Arena →</a>
      <div style="font:400 12px/1.5 -apple-system,Segoe UI,sans-serif;color:#aaa;margin-top:18px">${summary.sessions} coached pitch${summary.sessions === 1 ? "" : "es"} this week. Your per-pitch breakdown stays private to you.</div>
    </td></tr>
  </table>
  </td></tr></table></body></html>`;

  const textBody = [
    `Nice work this week, ${first} — ${weekLabel}`,
    ``,
    `You're at ${summary.bandLabel} this week.`,
    `Points: ${summary.points}   Strong sessions: ${summary.strong}   Deals: ${summary.deals}`,
    summary.best ? `Best pitch: ${summary.best.points} pts` : ``,
    ``,
    `Open your Arena: ${arenaUrl}`,
  ].join("\n");
  return { subject, htmlBody, textBody };
}

export interface RepDigestRunResult {
  repsEmailed: number;
  skippedNoActivity: number;
  skippedNoEmail: number;
  sendFailures: number;
  /** Already sent this week: a rerun of the job finds the rep's claim and sends nothing more. */
  skippedAlreadySent: number;
  /** The rep's sign-in address could not be read (a failed auth lookup, not a rep with no email). */
  emailReadFailures: number;
  emailConfigured: boolean;
}

/** Orchestrate the weekly REP digest: each rep with activity in the last 7 days gets their own progress email. */
export async function runWeeklyRepDigest(deps?: {
  admin?: SupabaseClient;
  send?: typeof sendTransactionalEmail;
  now?: number;
  appBaseUrl?: string;
}): Promise<RepDigestRunResult> {
  const admin = deps?.admin ?? createAdminClient();
  const send = deps?.send ?? sendTransactionalEmail;
  const now = deps?.now ?? Date.now();
  const sinceIso = new Date(now - WEEK_MS).toISOString();
  const base = (deps?.appBaseUrl ?? process.env.APP_BASE_URL ?? "https://elostate.com").replace(/\/$/, "");
  const weekLabel = new Date(now).toLocaleDateString("en-US", { month: "short", day: "numeric" });

  const result: RepDigestRunResult = {
    repsEmailed: 0,
    skippedNoActivity: 0,
    skippedNoEmail: 0,
    sendFailures: 0,
    skippedAlreadySent: 0,
    emailReadFailures: 0,
    emailConfigured: emailConfigured(),
  };
  // No mail provider configured: nothing can be sent, so read nothing and say so (the cron answers 500 on it).
  if (!result.emailConfigured) return result;

  // Paged by id, and a failed read throws to the cron's 500 (2026-12-10): this reads a week across EVERY company, so an
  // unpaged read stopped at 1000 rows (reps missing from the digest or under-counted), and a failed read sent nobody
  // a digest with the run reported as fine.
  const weekRows = await fetchAllPaged<{ agent_id: string; points: number; session_id: string | null }>(
    (from, to) =>
      admin
        .from("agent_point_ledger_by_channel")
        .select("id, agent_id, points, session_id")
        .in("channel", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
        .eq("reason", "session_score")
        .gte("created_at", sinceIso)
        .order("id")
        .range(from, to),
    { label: "digest week ledger" },
  );
  const byAgent = new Map<string, { points: number; session_id: string | null }[]>();
  for (const r of weekRows) {
    const id = String((r as { agent_id: string }).agent_id);
    if (!byAgent.has(id)) byAgent.set(id, []);
    byAgent.get(id)!.push({ points: Number((r as { points: number }).points), session_id: (r as { session_id: string | null }).session_id });
  }

  // Deals this week, per agent (service-role; grouped in JS).
  // The outcome and week filters once sat INSIDE the trailing comment of the line above them (a 2026-11-22 edit), so
  // every in-person session ever, of any outcome, counted as a deal this week. Found 2026-11-23, before it shipped.
  const sold = await fetchAllPaged<{ agent_id: string }>(
    (from, to) =>
      admin
        .from("coaching_sessions")
        .select("id, agent_id")
        .in("context", [...contextsOf("sales_coach")]) // Sales Coach: in-person only (0301, founder 2026-11-22)
        .eq("outcome", "sold")
        .gte("created_at", sinceIso)
        .order("id")
        .range(from, to),
    { label: "digest week deals" },
  );
  const dealsByAgent = new Map<string, number>();
  for (const s of sold) {
    const id = String((s as { agent_id: string }).agent_id);
    dealsByAgent.set(id, (dealsByAgent.get(id) ?? 0) + 1);
  }
  // Also credit a deal-only rep (a deal but no scored pitch this week) so they still get a digest.
  for (const id of dealsByAgent.keys()) if (!byAgent.has(id)) byAgent.set(id, []);

  const agentIds = [...byAgent.keys()];
  const profs = await fetchAllPagedIn<{ id: string; full_name: string | null; status: string | null; company_id?: string | null }>(
    agentIds,
    (chunk, from, to) => admin.from("profiles").select("id, full_name, status, company_id").in("id", chunk).order("id").range(from, to),
    { label: "digest names" },
  );
  const companyById = new Map(profs.map((p) => [String(p.id), p.company_id ?? null]));
  // One email per rep per week, whatever reruns the job (0591 once_claims scope rep_digest): the week is named by its
  // UTC Monday, so a rerun the same week finds the claim and sends nothing (open issue since 16 December).
  const weekKey = weekStartUtc(now);
  const nameById = new Map(profs.map((p) => [String((p as { id: string }).id), (p as { full_name: string | null }).full_name]));
  // A removed rep gets no digest (review 2026-12-14): they are off the team, so the arena links lead nowhere.
  const removed = new Set(profs.filter((p) => p.status === "removed").map((p) => String(p.id)));

  for (const [agentId, rows] of byAgent) {
    if (removed.has(agentId)) {
      result.skippedNoActivity += 1;
      continue;
    }
    const summary = summarizeRepWeek(rows, dealsByAgent.get(agentId) ?? 0);
    if (summary.sessions === 0 && summary.deals === 0) {
      result.skippedNoActivity += 1;
      continue;
    }
    const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(agentId);
    if (userErr) {
      // A failed lookup is not a rep without an address (review 2026-12-14): counted apart, so it fails the run.
      result.emailReadFailures += 1;
      console.error(`[weeklyDigest] rep email lookup failed agent=${agentId}: ${userErr.message}`);
      continue;
    }
    const to = userRes?.user?.email;
    if (!to) {
      result.skippedNoEmail += 1;
      continue;
    }
    const email = renderRepDigestEmail(summary, {
      repName: nameById.get(agentId) ?? "there",
      weekLabel,
      arenaUrl: `${base}/dashboard/sales-coach/my-progress`,
      sessionBaseUrl: `${base}/dashboard/sales-coach`,
    });
    const companyId = companyById.get(agentId) ?? null;
    const claim = { scope: "rep_digest" as const, key: `${agentId}:${weekKey}`, companyId: companyId ?? "" };
    if (companyId) {
      let won: Awaited<ReturnType<typeof claimOnce>>;
      try {
        won = await claimOnce(admin, claim);
      } catch (e) {
        // The claim could not be read either way: no email, rather than risk a second one; counted so the run fails.
        result.sendFailures += 1;
        console.error(`[weeklyDigest] rep digest claim failed agent=${agentId}: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      if (won === "taken") {
        result.skippedAlreadySent += 1;
        continue;
      }
    } else {
      // A rep with no company on their profile cannot be claimed (the claim names a company); sent as before, and said.
      console.warn(`[weeklyDigest] rep ${agentId} has no company: digest sent unclaimed`);
    }
    const sent = await send({ to, subject: email.subject, htmlBody: email.htmlBody, textBody: email.textBody, fromName: "ELOSTATE Sales Coach" });
    if (sent.ok) result.repsEmailed += 1;
    else {
      result.sendFailures += 1;
      // Nothing went out, so the claim is given back and a rerun this week tries this rep again.
      if (companyId) await releaseOnce(admin, claim);
    }
  }
  return result;
}

/** The UTC date (YYYY-MM-DD) of the Monday that starts the week holding `now`. */
export function weekStartUtc(now: number): string {
  const d = new Date(now);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}
