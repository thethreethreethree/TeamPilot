import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { getSession } from "@/lib/data/salesCoach";
import type { Callback } from "@/lib/coach/remote/followThrough";
import { claimOnce, releaseOnce, type OnceResult } from "@/lib/coach/remote/onceClaims";
import { companyToday } from "@/lib/coach/remote/revenue/daily";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/remote/:id/callbacks { followThroughId, index } — turn one callback the customer asked for into a
 * task in the existing Tasks module (RSS Phase 6, Gong F26.4; docs/rss/docs/05-ROUTES.md).
 *
 * A PERSON confirms each one (§3.3): the AI found "call me Thursday", the rep (or their manager) clicks Add. The
 * task is assigned to the call's rep, due on the date said (if any), and its description quotes the line and links
 * the call at that moment. Created through the CALLER's client so the tasks table's own RLS and event trigger
 * (0006) apply exactly as for any task; the link row (callback_tasks, 0281) makes it once-only.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, { id: "remote-callbacks", windowMs: 60_000, max: 20 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const { id } = await params;
  let body: { followThroughId?: unknown; index?: unknown };
  try {
    body = await readJsonObject(req);
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const ftId = typeof body.followThroughId === "string" ? body.followThroughId : "";
  const index = Number(body.index);
  if (!ftId || !Number.isInteger(index) || index < 0) return NextResponse.json({ error: "Which callback?" }, { status: 400 });

  const db = callerScopedDb(req) ?? (await createClient());
  const session = await getSession(id, db);
  if (!session) return NextResponse.json({ error: "Session not found or not accessible." }, { status: 404 });

  const { data: ft, error: ftErr } = await db
    .from("session_follow_through")
    .select("id, callbacks")
    .eq("id", ftId)
    .eq("session_id", id)
    .maybeSingle();
  // A failed read is not a missing row (review 2026-12-14): it answered Not found.
  if (ftErr) throw new Error(`[coach/remote/[id]/callbacks] read failed: ${ftErr.message}`);
  const item = ((ft?.callbacks ?? []) as Callback[])[index];
  if (!ft || !item) return NextResponse.json({ error: "Callback not found." }, { status: 404 });

  const admin = createAdminClient();
  const { data: existing, error: existingErr } = await admin
    .from("callback_tasks")
    .select("task_id")
    .eq("company_id", session.companyId)
    .eq("follow_through_id", ftId)
    .eq("item_index", index)
    .maybeSingle();
  // A failed read is not a missing row, a refusal or not-there-yet (review 2026-12-14).
  if (existingErr) throw new Error(`[coach/remote/[id]/callbacks] read failed: ${existingErr.message}`);
  if (existing) return NextResponse.json({ taskId: existing.task_id, already: true });

  // Claimed before the task is made (0567, review 2026-12-21): the rep and a manager clicking together both passed the
  // check above and made two tasks.
  const claimArgs = { scope: "callback_task" as const, key: `${ftId}:${index}`, companyId: session.companyId };
  let claim: OnceResult;
  try {
    claim = await claimOnce(admin, claimArgs);
  } catch (e) {
    console.error(`[callbacks] claim failed session=${id}: ${e instanceof Error ? e.message : String(e)}`);
    return NextResponse.json({ error: "Couldn't create the task — try again." }, { status: 500 });
  }
  if (claim === "taken") return NextResponse.json({ error: "This callback's task is already being added. Refresh in a moment." }, { status: 409 });

  const { data: rep } = await admin
    .from("profiles")
    .select("full_name")
    .eq("company_id", session.companyId)
    .eq("id", session.agentId)
    .maybeSingle();
  const at = item.atMs !== null ? `?t=${Math.floor(item.atMs / 1000)}` : "";
  // The call's day where the company is: its UTC date put a US-evening call on the next day (review 2026-12-15).
  const callDay = await companyToday(admin, session.companyId, new Date(session.startedAt));
  const description =
    `From the call "${session.clientLabel ?? "Untitled"}" on ${callDay}:\n` +
    `“${item.quote}”\n\nListen: /dashboard/sales-coach/${id}${at}`;

  const { data: task, error } = await db
    .from("tasks")
    .insert({
      company_id: session.companyId,
      title: item.what.slice(0, 200),
      description,
      status: "To Do",
      priority: "Medium",
      due_date: item.due,
      assignee: (rep?.full_name as string | null) ?? null,
      assignee_user_id: session.agentId,
    })
    .select("id")
    .single();
  if (error || !task) {
    console.error(`[callbacks] task insert failed session=${id}: ${error?.message ?? "no row"}`);
    await releaseOnce(admin, claimArgs); // nothing was made: adding it again works
    return NextResponse.json({ error: "Couldn't create the task." }, { status: 500 });
  }
  const { error: linkErr } = await admin.from("callback_tasks").insert({
    company_id: session.companyId,
    follow_through_id: ftId,
    item_index: index,
    task_id: task.id,
    created_by: ctx.userId,
  });
  if (linkErr) {
    // The task exists but the callback doesn't know it. Said, not answered as success (review 2026-12-21); the claim
    // stays, so adding again can't make a second task.
    console.error(`[callbacks] link insert failed session=${id}: ${linkErr.message}`);
    return NextResponse.json({ error: "The task was made but couldn't be linked to this callback — it's in Tasks.", taskId: task.id }, { status: 500 });
  }
  return NextResponse.json({ taskId: task.id, already: false });
}
