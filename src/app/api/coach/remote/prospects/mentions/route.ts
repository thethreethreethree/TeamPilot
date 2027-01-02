import { NextRequest, NextResponse } from "next/server";
import { callerScopedDb } from "@/lib/api/callerScopedDb";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/api/rateLimit";
import { resolveApiAuth } from "@/lib/api/resolveApiAuth";
import { listProspects } from "@/lib/coach/remote/prospects";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { unreadFor, unreadSmartCalls } from "@/lib/coach/remote/smartScans";

/**
 * GET /api/coach/remote/prospects/mentions?repId=&status= — for the CLOSED deals in a pipeline, which trackers were heard
 * on each deal's calls (2026-11-26, Gong ledger F20.10 "competitor mentions / any tracker mentioned vs not"). Same
 * pipeline scope as /api/coach/remote/prospects (own by default, a report's id, or "team"). `status=all` (gap C-DEAL-14,
 * the deal board's Trackers column) reads every deal, open ones too, and adds `heard` (deal → tracker ids) and `names`
 * (tracker id → name), so a saved board filter keeps working when a tracker is renamed.
 *
 * Every read goes through the CALLER's client: tracker hits follow the call's access (0276 rep or tree-allowed manager,
 * 0339 hidden calls), so a deal's mentions are only what this person may hear. Read on demand by the Sources view, not
 * on every pipeline load. Ids go in chunks of 150; a failed read is a 500, never "nothing was mentioned".
 *
 * `unread` (supervisor round 80): tracker name → the compared deals a SMART tracker never fully heard — a readable call of
 * the deal was left unread for it (0561, 0627: its AI read failed or didn't run; cross-exam round 81: any call, not only
 * all of them) and no tracker of that name was heard — so Win/Loss leaves them out of that name's "not mentioned" instead
 * of resting it on a call nobody read. Win/Loss groups by name, so a name some keyword tracker also carries is judged by
 * that tracker, which read every call (cross-exam round 81: a smart tracker's unread deals no longer drop out of it).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK = 150;

export async function GET(req: NextRequest) {
  const limited = rateLimit(req, { id: "remote-prospect-mentions", windowMs: 60_000, max: 30 });
  if (limited) return limited;
  const ctx = await resolveApiAuth(req);
  if (!ctx) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  const db = callerScopedDb(req) ?? (await createClient());
  const asked = new URL(req.url).searchParams.get("repId");
  if (asked && asked !== "team" && !UUID.test(asked)) return NextResponse.json({ error: "Unknown rep." }, { status: 400 });
  const repId = asked === "team" ? undefined : asked || ctx.userId;
  const fail = (what: string, msg: string) => {
    console.error(`[prospect-mentions] ${what} failed: ${msg}`);
    return NextResponse.json({ error: "Couldn't load what was said on these deals." }, { status: 500 });
  };

  const prospects = await listProspects(db, repId, { lite: true });
  if (prospects === null) return fail("prospects", "listProspects");
  const all = new URL(req.url).searchParams.get("status") === "all";
  const closedIds = prospects.filter((p) => all || p.status === "won" || p.status === "lost").map((p) => p.id);
  if (closedIds.length === 0) return NextResponse.json(all ? { mentions: {}, withCalls: [], heard: {}, names: {} } : { mentions: {}, withCalls: [] });

  // Deal → its calls.
  const sessionsOf = new Map<string, string[]>();
  for (let i = 0; i < closedIds.length; i += CHUNK) {
    const { data, error } = await fetchAllPagedResult<{ prospect_id: string; session_id: string; id: number }>(
      (from, to) => db.from("remote_prospect_calls").select("prospect_id, session_id, id").in("prospect_id", closedIds.slice(i, i + CHUNK)).order("id", { ascending: true }).range(from, to),
      { label: "mention calls", maxRows: 100_000 },
    );
    if (error) return fail("calls", error.message);
    for (const r of data ?? []) sessionsOf.set(String(r.prospect_id), [...(sessionsOf.get(String(r.prospect_id)) ?? []), String(r.session_id)]);
  }
  const sessionIds = [...new Set([...sessionsOf.values()].flat())];

  // Each call's CURRENT transcript version — its newest stats version, as the adoption board reads it (review
  // 2026-11-26: a hit on an old version, e.g. a mis-hearing a re-transcription fixed, must not count). A call with no
  // stats row hasn't been analyzed, or isn't one this person may read: it neither mentions nor counts.
  const versionOf = new Map<string, number>();
  for (let i = 0; i < sessionIds.length; i += CHUNK) {
    const { data, error } = await fetchAllPagedResult<{ session_id: string; transcript_version: number; id: number }>(
      (from, to) => db.from("session_interaction_stats").select("session_id, transcript_version, id").in("session_id", sessionIds.slice(i, i + CHUNK)).order("id", { ascending: true }).range(from, to),
      { label: "mention versions", maxRows: 200_000 },
    );
    if (error) return fail("versions", error.message);
    for (const s of data ?? []) versionOf.set(String(s.session_id), Math.max(versionOf.get(String(s.session_id)) ?? 0, Number(s.transcript_version)));
  }

  // An erased call (0615) keeps its stats and deal link but its tracker hits are deleted, so it would read as a call
  // where nothing was said and put its deal among "not mentioned" (cross-exam round 75). It neither mentions nor counts.
  const analyzed = [...versionOf.keys()];
  for (let i = 0; i < analyzed.length; i += CHUNK) {
    const chunk = analyzed.slice(i, i + CHUNK);
    const { data, error } = await db.from("coaching_sessions").select("id").in("id", chunk).not("erased_at", "is", null);
    if (error) return fail("erased calls", error.message);
    for (const e of (data ?? []) as Array<{ id: string }>) versionOf.delete(String(e.id));
  }

  // Call → trackers heard on its current transcript.
  const trackersOn = new Map<string, Set<string>>();
  const trackerIds = new Set<string>();
  const readable = sessionIds.filter((s) => versionOf.has(s));
  for (let i = 0; i < readable.length; i += CHUNK) {
    const { data, error } = await fetchAllPagedResult<{ session_id: string; tracker_id: string; transcript_version: number; id: number }>(
      (from, to) => db.from("tracker_hits").select("session_id, tracker_id, transcript_version, id").in("session_id", readable.slice(i, i + CHUNK)).order("id", { ascending: true }).range(from, to),
      { label: "mention hits", maxRows: 200_000 },
    );
    if (error) return fail("hits", error.message);
    for (const h of data ?? []) {
      const s = String(h.session_id);
      if (Number(h.transcript_version) !== versionOf.get(s)) continue;
      if (!trackersOn.has(s)) trackersOn.set(s, new Set());
      trackersOn.get(s)!.add(String(h.tracker_id));
      trackerIds.add(String(h.tracker_id));
    }
  }
  const nameOf = new Map<string, string>();
  const smartIds: string[] = [];
  const tids = [...trackerIds];
  for (let i = 0; i < tids.length; i += CHUNK) {
    const { data, error } = await db.from("keyword_trackers").select("id, name, kind").in("id", tids.slice(i, i + CHUNK));
    if (error) return fail("tracker names", error.message);
    for (const t of (data ?? []) as Array<{ id: string; name: string; kind?: string | null }>) {
      nameOf.set(String(t.id), t.name);
      if (t.kind === "smart") smartIds.push(String(t.id));
    }
  }
  // Which readable calls each smart tracker never heard (0561, 0627). Read only when a smart tracker was heard somewhere.
  const smartUnread = smartIds.length ? await unreadSmartCalls(db, readable) : new Set<string>();
  if (!smartUnread) return fail("smart reads", "unreadSmartCalls");
  const unreadOf = new Map(smartIds.map((t) => [t, unreadFor(smartUnread, t) ?? new Set<string>()]));
  // Names every one of whose trackers is smart: only those can be "not read yet" for a deal.
  const smartSet = new Set(smartIds);
  const smartOnlyNames = new Set([...nameOf].filter(([, n]) => [...nameOf].every(([id, m]) => m !== n || smartSet.has(id))).map(([, n]) => n));

  const mentions: Record<string, string[]> = {};
  const heard: Record<string, string[]> = {};
  // Deals with at least one analyzed call this person may read — the only deals that COULD have a mention, so the
  // only ones compared (review 2026-11-26: a deal with no readable call is not "not mentioned").
  const withCalls: string[] = [];
  const unread: Record<string, string[]> = {};
  for (const pid of closedIds) {
    const calls = (sessionsOf.get(pid) ?? []).filter((s) => versionOf.has(s));
    if (calls.length) withCalls.push(pid);
    const names = new Set<string>();
    const ids = new Set<string>();
    for (const s of calls) {
      for (const t of trackersOn.get(s) ?? []) {
        if (!nameOf.has(t)) continue;
        names.add(nameOf.get(t)!);
        ids.add(t);
      }
    }
    if (names.size) mentions[pid] = [...names].sort();
    const unreadNames = new Set<string>();
    for (const [t, skip] of unreadOf) {
      const name = nameOf.get(t)!;
      if (!calls.length || names.has(name) || !smartOnlyNames.has(name) || !calls.some((s) => skip.has(s))) continue;
      unreadNames.add(name);
    }
    for (const name of unreadNames) (unread[name] ??= []).push(pid);
    if (ids.size) heard[pid] = [...ids].sort((a, b) => nameOf.get(a)!.localeCompare(nameOf.get(b)!));
  }
  return NextResponse.json(all ? { mentions, withCalls, heard, names: Object.fromEntries(nameOf), unread } : { mentions, withCalls, unread });
}
