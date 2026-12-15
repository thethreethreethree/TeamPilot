import type { SupabaseClient } from "@supabase/supabase-js";
import { shareState, type ShareEvent, type ShareState } from "@/lib/coach/recordings/shareState";
import { fetchAllPagedIn } from "@/lib/supabase/paginate";

/**
 * RSS Phase 5 — snippets and the library (Gong F9.13, F12.5, F12.6). Ported from the scaffold's snippets.ts.
 *
 * CONSENT IS ONE VERDICT. Whether a call may be played to peers is shareState(...).shareable over 0260's log — the
 * same verdict the Recordings tab's "Save as team example" uses. This module only gathers each call's events and
 * returns that verdict; nothing here decides consent a second way (§2.2).
 */
export class SnippetError extends Error {}

/** A snippet must be whole ms, inside the recording (when its length is known), and at least one second. */
export function validateSnippet(startMs: number, endMs: number, sessionMs: number | null): void {
  if (!Number.isInteger(startMs) || !Number.isInteger(endMs)) throw new SnippetError("Times must be whole milliseconds.");
  if (startMs < 0) throw new SnippetError("A clip can't start before the call.");
  if (sessionMs !== null && endMs > sessionMs) throw new SnippetError("A clip must sit inside the recording.");
  if (endMs - startMs < 1000) throw new SnippetError("A clip must be at least one second long.");
}

/** Who may play a library item: the rep, anyone who may view the rep, and peers only while the rep's consent stands. */
export function canPlay(opts: { viewerIsRep: boolean; viewerCanViewRep: boolean; inCompanyFolder: boolean; shareable: boolean }): boolean {
  if (opts.viewerIsRep || opts.viewerCanViewRep) return true;
  return opts.inCompanyFolder && opts.shareable;
}

/** The consent state per call (session), from every pitch score of that call. Company-pinned service-role read. */
export async function shareBySession(
  admin: SupabaseClient,
  companyId: string,
  sessionIds: readonly string[],
): Promise<Map<string, { pitchId: string | null; share: ShareState }>> {
  const out = new Map<string, { pitchId: string | null; share: ShareState }>();
  const none = shareState([]);
  for (const id of sessionIds) out.set(id, { pitchId: null, share: none });
  if (sessionIds.length === 0) return out;
  // Both reads paged by id and IN_CHUNK ids a request (2026-12-10). Unpaged, the share-event read stopped at
  // PostgREST's 1000 rows in no order, and could drop a call's LATEST answer — a withdrawn consent could read as the
  // earlier "granted". A failed read throws (review 2026-12-15); the caller answers it as a failed read.
  let pitches: Array<{ id: string; session_id: string }>;
  try {
    pitches = await fetchAllPagedIn<{ id: string; session_id: string }>(
      [...sessionIds],
      (chunk, from, to) => admin.from("pitch_scores").select("id, session_id").eq("company_id", companyId).in("session_id", chunk).order("id").range(from, to),
      { label: "library pitches" },
    );
  } catch (e) {
    // Thrown, not "nobody approved" (review 2026-12-15): that default showed teammates an empty company library and
    // managers every item as waiting on approval. Each caller answers a failed read as one (still closed: no play).
    throw new Error(`[library] pitch read failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const sessionByPitch = new Map(pitches.map((p) => [String(p.id), String(p.session_id)]));
  if (sessionByPitch.size === 0) return out;
  let events: Array<{ pitch_id: string; kind: ShareEvent["kind"]; actor_id: string; note: string | null; created_at: string }>;
  try {
    events = await fetchAllPagedIn(
      [...sessionByPitch.keys()],
      (chunk, from, to) =>
        admin.from("recording_share_events").select("id, pitch_id, kind, actor_id, note, created_at").eq("company_id", companyId).in("pitch_id", chunk).order("id").range(from, to),
      { label: "library share events" },
    );
  } catch (e) {
    throw new Error(`[library] share read failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  const bySession = new Map<string, ShareEvent[]>();
  for (const e of events) {
    const s = sessionByPitch.get(String(e.pitch_id));
    if (!s) continue;
    bySession.set(s, [...(bySession.get(s) ?? []), { kind: e.kind, actorId: String(e.actor_id), note: e.note, createdAt: e.created_at }]);
  }
  for (const [pitchId, s] of sessionByPitch) {
    out.set(s, { pitchId, share: shareState(bySession.get(s) ?? []) });
  }
  return out;
}

/** 0346 (F12.6): which folders are archived now — the latest archive/restore per folder wins (by id). Pure. */
export function archivedFolderIds(events: Array<{ id: number; folder_id: string; kind: string }>): Set<string> {
  const latest = new Map<string, { id: number; kind: string }>();
  for (const e of events) {
    // 0360: a folder's events include moves; only archive/restore decide whether it is archived.
    if (e.kind !== "archive" && e.kind !== "restore") continue;
    const had = latest.get(String(e.folder_id));
    if (!had || e.id > had.id) latest.set(String(e.folder_id), { id: e.id, kind: e.kind });
  }
  return new Set([...latest].filter(([, v]) => v.kind === "archive").map(([k]) => k));
}

/**
 * Nested folders (0353, Gong ledger F12.6). A folder is named as a path — "Objections / Pricing" — and each level is a
 * folder; its parent is set when it's created and changed only by a move EVENT (0360; folders are never updated, 0280),
 * read through library_folders_current. At most MAX_FOLDER_DEPTH levels.
 */
export const MAX_FOLDER_DEPTH = 3;
export class FolderPathError extends Error {}

/** "Objections / Pricing" → ["Objections", "Pricing"]: trimmed, spaces collapsed, empty levels dropped. Throws FolderPathError. */
export function folderPathParts(raw: string): string[] {
  const parts = raw.split("/").map((p) => p.trim().replace(/\s+/g, " ")).filter(Boolean);
  if (parts.length === 0) throw new FolderPathError("Give the folder a name.");
  if (parts.length > MAX_FOLDER_DEPTH) throw new FolderPathError(`Folders go at most ${MAX_FOLDER_DEPTH} levels deep (e.g. Objections / Pricing / Spectrum).`);
  if (parts.some((p) => p.length > 60)) throw new FolderPathError("Each folder name is up to 60 characters.");
  return parts;
}

export type FolderNode = { id: string; parent_id: string | null; name: string };

/** Each folder's full path ("Objections / Pricing"). A parent outside the list shows the folder by its own name. Pure. */
export function folderPaths(folders: FolderNode[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [String(f.id), f]));
  const out = new Map<string, string>();
  for (const f of folders) {
    const names = [f.name];
    let p = f.parent_id ? byId.get(String(f.parent_id)) : undefined;
    // The database caps depth at MAX_FOLDER_DEPTH; the bound here only guards a malformed list.
    for (let i = 0; p && i < MAX_FOLDER_DEPTH; i += 1) {
      names.unshift(p.name);
      p = p.parent_id ? byId.get(String(p.parent_id)) : undefined;
    }
    out.set(String(f.id), names.join(" / "));
  }
  return out;
}

/** Folders with an archived folder above them (not counting themselves): archiving a folder hides what's inside it. Pure. */
export function underArchived(folders: FolderNode[], archived: Set<string>): Set<string> {
  const byId = new Map(folders.map((f) => [String(f.id), f]));
  const out = new Set<string>();
  for (const f of folders) {
    let p = f.parent_id ? byId.get(String(f.parent_id)) : undefined;
    for (let i = 0; p && i < MAX_FOLDER_DEPTH; i += 1) {
      if (archived.has(String(p.id))) {
        out.add(String(f.id));
        break;
      }
      p = p.parent_id ? byId.get(String(p.parent_id)) : undefined;
    }
  }
  return out;
}

/**
 * Saving a whole call into a folder that already holds it (OPEN.md 2026-12-06 library-duplicates): library_items (0280)
 * has no uniqueness rule, so every add made another item and a call could sit in "Listen later" twice. The route now
 * reuses the folder's live item for that call instead. Only whole calls (a clip is its own moment, never merged), and
 * only when the add brings no note or the same note — a different note is something new the person wrote, kept as its
 * own item. Returns the item to reuse, or null to insert. Oldest live match first, so repeated adds settle on one.
 */
export function reusableItem(
  existing: Array<{ id: string; note: string | null; created_at: string }>,
  removedIds: Set<string>,
  note: string | null,
): string | null {
  const live = existing.filter((i) => !removedIds.has(String(i.id))).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  const match = live.find((i) => note === null || (i.note ?? null) === note);
  return match ? String(match.id) : null;
}
