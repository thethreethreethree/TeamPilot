import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { recordAudit } from "@/lib/audit/recordAudit";
import { fetchAllPagedInResult, fetchAllPagedResult } from "@/lib/supabase/paginate";
import { ERASURE_KINDS, ErasureInputError, maskedHint, normaliseIdentifier, type ErasureKind } from "@/lib/coach/remote/erasure";
import { buildPersonExport, exportFileName, type ExportInput } from "@/lib/coach/remote/personExport";
import { readJsonObject } from "@/lib/api/readJsonObject";

/**
 * POST /api/coach/remote/erasure/export — a copy of one customer's data (C-SEC-07). Company admins only.
 *   { kind, value, sessionIds, prospectIds?, contactIds?, accountIds? } → a JSON file (personExport.ts says what is in it
 *   and what isn't).
 *
 * The search runs again here with the erasure's own functions, and only what it returns may be copied: whatever ids a
 * client sends, it can never reach a call, prospect, contact or account that doesn't mention this customer. Any read
 * that fails stops the whole file — a copy that silently missed a call would be read as complete. The identifier is
 * never stored; the audit row has the masked hint and counts only.
 */
export const maxDuration = 120;

const MISSING = new Set(["PGRST205", "PGRST202", "42P01", "42883"]);
const fail = (error: string, status = 500) => NextResponse.json({ error }, { status });
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : []);

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-erasure-export", windowMs: 60_000, max: 10 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return fail("Not authenticated.", 401);
  if (!ctx.isAdmin) return fail("Only a company admin can copy a customer's data.", 403);

  let b: Record<string, unknown>;
  try {
    b = await readJsonObject(req);
  } catch {
    return fail("Expected a JSON body.", 400);
  }
  const kind = (ERASURE_KINDS as readonly string[]).includes(String(b.kind)) ? (b.kind as ErasureKind) : null;
  if (!kind) return fail("Search by phone, email or client name.", 400);
  let normalised: string;
  try {
    normalised = normaliseIdentifier(kind, String(b.value ?? ""));
  } catch (e) {
    if (e instanceof ErasureInputError) return fail(e.message, 400);
    throw e;
  }
  const asked = { sessions: ids(b.sessionIds), prospects: ids(b.prospectIds), contacts: ids(b.contactIds), accounts: ids(b.accountIds) };
  if (asked.sessions.length + asked.prospects.length + asked.contacts.length + asked.accounts.length === 0) {
    return fail("Tick at least one call, prospect, contact or account to copy.", 400);
  }

  const admin = createAdminClient();
  const args = { p_company: ctx.companyId, p_kind: kind, p_value: normalised };
  const [calls, plans, prospects, people, briefHits] = await Promise.all([
    admin.rpc("rss_erasure_matches", args),
    admin.rpc("rss_erasure_day_plan_matches", args),
    admin.rpc("rss_erasure_prospect_matches", args),
    admin.rpc("rss_erasure_contact_matches", args),
    admin.rpc("rss_erasure_brief_matches", args),
  ]);
  if (calls.error) {
    console.error(`[erasure-export] search failed company=${ctx.companyId}: ${calls.error.message}`);
    return MISSING.has(String(calls.error.code)) ? fail("Erasure isn't set up on this database yet.", 503) : fail("The search failed. Nothing was copied.");
  }
  // The other searches came later (0322, 0323, 0370); one that isn't there yet finds nothing, as in the erasure.
  for (const r of [plans, prospects, people, briefHits]) {
    if (r.error && !MISSING.has(String(r.error.code))) {
      console.error(`[erasure-export] search failed company=${ctx.companyId}: ${r.error.message}`);
      return fail("The search failed. Nothing was copied.");
    }
  }
  const callRows = (calls.data ?? []) as Array<{ session_id: string; started_at: string; agent_id: string; client_label: string | null; context: string }>;
  const prospectRows = ((prospects.error ? [] : prospects.data) ?? []) as Array<{ prospect_id: string; name: string | null; organization: string | null }>;
  const peopleRows = ((people.error ? [] : people.data) ?? []) as Array<{ entity: "contact" | "account"; id: string; name: string | null; detail: string | null }>;
  const dayPlans = ((plans.error ? [] : plans.data) ?? []) as unknown[];
  const briefRows = ((briefHits.error ? [] : briefHits.data) ?? []) as Array<{ entity: ExportInput["briefsAndNotes"][number]["entity"]; brief_id: number | string; subject_name: string | null }>;

  const allowed = (rows: string[]) => new Set(rows);
  const okCalls = allowed(callRows.map((c) => String(c.session_id)));
  const okProspects = allowed(prospectRows.map((p) => String(p.prospect_id)));
  const okContacts = allowed(peopleRows.filter((p) => p.entity === "contact").map((p) => String(p.id)));
  const okAccounts = allowed(peopleRows.filter((p) => p.entity === "account").map((p) => String(p.id)));
  if (asked.sessions.some((x) => !okCalls.has(x)) || asked.prospects.some((x) => !okProspects.has(x))
      || asked.contacts.some((x) => !okContacts.has(x)) || asked.accounts.some((x) => !okAccounts.has(x))) {
    return fail("Some of those don't mention this customer. Search again and tick from the results.", 400);
  }

  const S = asked.sessions;
  const none = { data: [], error: null };
  // Every brief and note naming them (0456/0464): their text, read by the ids the search returned, pinned to the company.
  const idsOf = (...kinds: string[]) => briefRows.filter((b) => kinds.includes(b.entity)).map((b) => Number(b.brief_id));
  const [dealBriefs, accountBriefs, subjectNotes, playbookNotes, aiFields, engageNotes, dealTodos, researchReports, personalFields] = await Promise.all([
    idsOf("deal").length ? admin.from("deal_briefs").select("id, brief, created_at").eq("company_id", ctx.companyId).in("id", idsOf("deal")) : none,
    idsOf("account").length ? admin.from("account_briefs").select("id, brief, created_at").eq("company_id", ctx.companyId).in("id", idsOf("account")) : none,
    idsOf("deal_note", "contact_note", "account_note").length ? admin.from("subject_notes").select("id, body, created_at").eq("company_id", ctx.companyId).in("id", idsOf("deal_note", "contact_note", "account_note")) : none,
    // 0516: a deal's playbook notes and reads, AI field answers and Engage step notes naming them.
    idsOf("playbook_note").length ? admin.from("deal_element_notes").select("id, note, ai, created_at").eq("company_id", ctx.companyId).in("id", idsOf("playbook_note")) : none,
    idsOf("ai_field").length ? admin.from("deal_ai_field_values").select("id, value, cites, created_at").eq("company_id", ctx.companyId).in("id", idsOf("ai_field")) : none,
    idsOf("engage_note").length ? admin.from("engage_activities").select("id, note, created_at").eq("company_id", ctx.companyId).in("id", idsOf("engage_note")) : none,
    // 0517: a deal's to-dos naming them (the remote_prospect_tasks row, with its to-do's words).
    idsOf("deal_todo").length ? admin.from("remote_prospect_tasks").select("id, created_at, task:tasks(title, description)").eq("company_id", ctx.companyId).in("id", idsOf("deal_todo")) : none,
    // C-AI-31 / C-AI-11: a research report on a deal or account naming them.
    idsOf("research_report").length ? admin.from("research_reports").select("id, report, created_at").eq("company_id", ctx.companyId).in("id", idsOf("research_report")) : none,
    // C-DEAL-63 (0600): a teammate's own text field on a deal naming them. Only its value: not who wrote it or the field's name.
    // Read in chunks: how many of a rep's fields name a person has no bound.
    idsOf("personal_field").length
      ? fetchAllPagedInResult<{ id: number; value: unknown; created_at: string }>(idsOf("personal_field").map(String), (chunk, f, t) => admin.from("personal_deal_field_values").select("id, value, created_at").eq("company_id", ctx.companyId).in("id", chunk).order("id").range(f, t), { label: "customer export personal fields" })
      : none,
  ]);
  for (const r of [dealBriefs, accountBriefs, subjectNotes, playbookNotes, aiFields, engageNotes, dealTodos, researchReports, personalFields]) {
    if (r.error) {
      console.error(`[erasure-export] brief read failed company=${ctx.companyId}: ${r.error.message}`);
      return fail("Part of their data couldn't be read, so no file was made. Try again.");
    }
  }
  type BriefText = { id: number | string; brief?: unknown; body?: string; created_at: string };
  const textOf = (rows: unknown, field: "brief" | "body") => new Map(((rows ?? []) as BriefText[]).map((r) => [Number(r.id), { content: r[field], at: r.created_at }]));
  const briefText = { deal: textOf(dealBriefs.data, "brief"), account: textOf(accountBriefs.data, "brief"), note: textOf(subjectNotes.data, "body") };
  const rowsBy = (rows: unknown, content: (r: Record<string, unknown>) => unknown) =>
    new Map(((rows ?? []) as Array<Record<string, unknown>>).map((r) => [Number(r.id), { content: content(r), at: String(r.created_at) }]));
  const dealText = {
    playbook_note: rowsBy(playbookNotes.data, (r) => ({ note: r.note ?? null, aiRead: r.ai ?? null })),
    ai_field: rowsBy(aiFields.data, (r) => ({ value: r.value ?? null, cites: r.cites ?? null })),
    engage_note: rowsBy(engageNotes.data, (r) => r.note ?? null),
    deal_todo: rowsBy(dealTodos.data, (r) => {
      const t = (Array.isArray(r.task) ? r.task[0] : r.task) as { title?: string | null; description?: string | null } | null | undefined;
      return { title: t?.title ?? null, description: t?.description ?? null };
    }),
    research_report: rowsBy(researchReports.data, (r) => r.report ?? null),
    personal_field: rowsBy(personalFields.data, (r) => (r.value as { text?: string } | null)?.text ?? null),
  };
  const [sessions, lines, notes, summaries, briefs] = await Promise.all([
    S.length ? admin.from("coaching_sessions").select("id, audio_asset_url").eq("company_id", ctx.companyId).in("id", S) : none,
    S.length
      ? fetchAllPagedResult<ExportInput["lines"][number]>((f, t) => admin.from("coaching_transcript_segments_current").select("session_id, speaker, text, seq").in("session_id", S).order("session_id").order("seq").order("id").range(f, t), { label: "customer export lines" })
      : none,
    S.length
      ? fetchAllPagedResult<ExportInput["notes"][number]>((f, t) => admin.from("call_notes").select("session_id, body, created_at, at_ms").eq("company_id", ctx.companyId).in("session_id", S).order("id").range(f, t), { label: "customer export notes" })
      : none,
    S.length
      ? fetchAllPagedResult<ExportInput["summaries"][number]>((f, t) => admin.from("after_pitch_summaries").select("session_id, payload, created_at").eq("company_id", ctx.companyId).in("session_id", S).order("id").range(f, t), { label: "customer export summaries" })
      : none,
    S.length
      ? fetchAllPagedResult<ExportInput["briefs"][number]>((f, t) => admin.from("remote_call_briefs").select("session_id, key_points, next_steps, transcript_version").eq("company_id", ctx.companyId).in("session_id", S).order("id").range(f, t), { label: "customer export briefs" })
      : none,
  ]);
  for (const r of [sessions, lines, notes, summaries, briefs]) {
    if (r.error) {
      console.error(`[erasure-export] read failed company=${ctx.companyId}: ${r.error.message}`);
      return fail("Part of their data couldn't be read, so no file was made. Try again.");
    }
  }
  const audio = new Map(((sessions.data ?? []) as Array<{ id: string; audio_asset_url: string | null }>).map((s) => [String(s.id), Boolean(s.audio_asset_url)]));
  const picked = callRows.filter((c) => S.includes(String(c.session_id)));
  const repIds = [...new Set(picked.map((c) => String(c.agent_id)))];
  const { data: reps } = repIds.length ? await admin.from("profiles").select("id, full_name").eq("company_id", ctx.companyId).in("id", repIds) : { data: [] };
  const repName = new Map(((reps ?? []) as Array<{ id: string; full_name: string | null }>).map((r) => [String(r.id), r.full_name]));

  const hint = maskedHint(kind, normalised);
  const generatedAt = new Date().toISOString();
  const file = buildPersonExport({
    hint,
    generatedAt,
    calls: picked.map((c) => ({ sessionId: String(c.session_id), startedAt: c.started_at, repName: repName.get(String(c.agent_id)) ?? null, clientLabel: c.client_label, channel: c.context, hasRecording: audio.get(String(c.session_id)) ?? false })),
    lines: (lines.data ?? []) as ExportInput["lines"],
    notes: (notes.data ?? []) as ExportInput["notes"],
    summaries: (summaries.data ?? []) as ExportInput["summaries"],
    briefs: (briefs.data ?? []) as ExportInput["briefs"],
    prospects: prospectRows.filter((p) => asked.prospects.includes(String(p.prospect_id))),
    contacts: peopleRows.filter((p) => p.entity === "contact" && asked.contacts.includes(String(p.id))).map((p) => ({ name: p.name, title: p.detail })),
    accounts: peopleRows.filter((p) => p.entity === "account" && asked.accounts.includes(String(p.id))).map((p) => ({ name: p.name })),
    briefsAndNotes: briefRows.flatMap((b) => {
      const t = (b.entity === "deal" ? briefText.deal : b.entity === "account" ? briefText.account
        : b.entity === "playbook_note" || b.entity === "ai_field" || b.entity === "engage_note" || b.entity === "deal_todo" || b.entity === "research_report" || b.entity === "personal_field" ? dealText[b.entity] : briefText.note).get(Number(b.brief_id));
      return t ? [{ entity: b.entity, about: b.subject_name, content: t.content, at: t.at }] : [];
    }),
    dayPlansMentioning: dayPlans.length,
  });

  await recordAudit(admin, {
    companyId: ctx.companyId,
    actorId: ctx.userId,
    action: "erasure.export",
    objectType: "erasure_export",
    objectId: hint,
    meta: { hint, kind, sessions: S.length, prospects: asked.prospects.length, contacts: asked.contacts.length, accounts: asked.accounts.length, briefsAndNotes: briefRows.length },
  });
  return new NextResponse(JSON.stringify(file, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${exportFileName(generatedAt)}"`, "Cache-Control": "no-store" },
  });
}
