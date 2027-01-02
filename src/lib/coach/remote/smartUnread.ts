/**
 * The calls a smart tracker never heard (0561, 0627). The set itself: calls whose newest read did not work for any smart
 * tracker (the AI answer was unreadable, a read or write failed, or the read did not run, §3.4 control). `only`: calls
 * read for some smart trackers and not others (session → the trackers not read; supervisor round 80: a later group
 * failing, or trackers past the reads one scan may make), so the trackers that were read keep the call.
 */
export type SmartUnread = ReadonlySet<string> & { only?: ReadonlyMap<string, ReadonlySet<string>> };

/** The calls this smart tracker never heard: every call unread for all, and those unread for it alone. Pure. */
export function unreadFor(u: SmartUnread | null | undefined, trackerId: string): ReadonlySet<string> | null {
  if (!u) return null;
  if (!u.only?.size) return u;
  const out = new Set(u);
  for (const [sid, ts] of u.only) if (ts.has(trackerId)) out.add(sid);
  return out;
}

/** Adds `from`'s calls to `into` (both parts). Returns `into`. */
export function addUnread(into: Set<string> & { only?: Map<string, Set<string>> }, from: SmartUnread): Set<string> & { only?: Map<string, Set<string>> } {
  for (const sid of from) into.add(sid);
  for (const [sid, ts] of from.only ?? []) {
    into.only ??= new Map();
    const had = into.only.get(sid) ?? new Set<string>();
    for (const t of ts) had.add(t);
    into.only.set(sid, had);
  }
  return into;
}
