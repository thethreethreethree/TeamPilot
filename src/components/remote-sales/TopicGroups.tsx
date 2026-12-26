"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus, Sparkles } from "lucide-react";
import { topicKey } from "@/lib/coach/remote/market";
import { errorText } from "@/lib/http/errorText";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { getJson, ServerSaid } from "@/lib/finance/getJson";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { sendJson } from "@/lib/http/fetchJson";
import { freedRunLine, heldRunLine, usePaidRunHold } from "@/lib/http/usePaidRunHold";
import { UnsavedResult } from "@/components/system/UnsavedResult";

/**
 * Topic groups on Market (2026-11-23, 0319; founder picker "AI suggests, manager OKs"). Managers see the groups in use
 * and can ask the AI for suggestions: each suggestion can be renamed, have topics unticked, then accepted or skipped.
 * Nothing changes the counts until a manager accepts. Reps see nothing here (the grouped names already show in Topics).
 * "Make a group" / "Edit" (2026-11-23): the manager names a group and ticks topics from those that may be grouped (the
 * server's own list — 2+ calls, not in another group); an edit saves a new group and retires the old one.
 * Suggest is a paid AI run that is never saved: an answer that was lost, or the route's busy answer, holds the button
 * until that run has had time to finish (usePaidRunHold, sweep 2026-12-26), so one press pays for one set.
 */
/** The suggest route's maxDuration (src/app/api/coach/remote/market/topic-groups/suggest/route.ts). */
const SUGGEST_MAX_S = 60;
const SUGGEST_WHAT = "The set of suggested groups";
type Group = { id: string; name: string; members: string[]; source: string };
type Suggestion = { name: string; members: string[]; counts: number[] };
type Draft = Suggestion & { keep: boolean[]; saving?: boolean; error?: string };
type Candidate = { name: string; calls: number };
type Form = { editing: string | null; name: string; picked: Set<string>; candidates: Candidate[] | null; filter: string; failed?: boolean; saving?: boolean; error?: string };

export function TopicGroups({ module, onChanged }: { module: "remote_sales" | "sales_coach"; onChanged: () => void }) {
  const [canManage, setCanManage] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // The route's own sentence when it refused the read (a signed-out read says to sign in again); null for a bare failure
  // (supervisor round 5: the lines never said why).
  const [loadReason, setLoadReason] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [asking, setAsking] = useState(false);
  const suggestRun = usePaidRunHold(SUGGEST_MAX_S, "topic-groups-suggest");
  const suggestHold = suggestRun.holds[module];
  // `alert`: the note is a refusal, announced as one; a note that only informs is a status (sweep 2026-12-25: every note
  // was a status, so a refusal was never announced).
  const [noteSaid, setNoteSaid] = useState<{ text: string; alert: boolean } | null>(null);
  const note = noteSaid?.text ?? null;
  const say = (text: string | null, alert = false) => setNoteSaid(text === null ? null : { text, alert });
  const [form, setForm] = useState<Form | null>(null);
  // A note whose read failed, with the form it takes once a read works: Try again reads the list in place, where
  // reloading the page threw away an open form (sweep 2026-12-25). Any read that lands settles it.
  const [failedNote, setFailedNote] = useState<{ said: string; whenRead: string } | null>(null);
  const failedNoteRef = useRef<{ said: string; whenRead: string } | null>(null);
  const sayFailed = (f: { said: string; whenRead: string } | null) => {
    failedNoteRef.current = f;
    setFailedNote(f);
  };

  // Only the newest read counts (cross-exam 2026-12-24): a save, an ungroup and a Try again each reload, and a slower,
  // older answer must neither bring back groups from before the change nor clear the failure line.
  const latest = useLatestOnly();
  // Resolves to true when this read landed, false when it failed (the groups on screen stay), or SUPERSEDED.
  const load = useCallback(async (): Promise<boolean | typeof SUPERSEDED> => {
    const isLatest = latest();
    try {
      const j = await getJson<{ canManage: boolean; groups: Group[] }>("/api/coach/remote/market/topic-groups", { cache: "no-store" });
      if (!isLatest()) return SUPERSEDED;
      setCanManage(j.canManage);
      setGroups(j.groups);
      setLoadFailed(false);
      const f = failedNoteRef.current;
      if (f) {
        failedNoteRef.current = null;
        setFailedNote(null);
        setNoteSaid((n) => (n?.text === f.said ? { text: f.whenRead, alert: false } : n));
      }
      return true;
    } catch (e) {
      if (!isLatest()) return SUPERSEDED;
      setLoadReason(e instanceof ServerSaid ? e.message : null);
      setLoadFailed(true);
      return false;
    }
  }, [latest]);
  useEffect(() => {
    void load();
  }, [load]);

  // Who may manage groups is known only from a read that succeeds, so a failed FIRST read is said here, before that
  // check: otherwise a manager saw no section and no reason (supervisor 2026-12-24). Someone who cannot manage sees
  // the section go once Try again answers.
  if (!canManage) {
    if (!loadFailed || groups !== null) return null;
    return (
      <section aria-label="Topic groups" className="rounded-xl border border-default bg-surface p-3">
        <LoadFailedLine onRetry={() => load()} className="text-xs text-muted">
          Couldn&apos;t load the topic groups{loadErrorSuffix(loadReason, "the topic groups")}.
        </LoadFailedLine>
      </section>
    );
  }

  const suggest = async () => {
    setAsking(true);
    say(null);
    sayFailed(null);
    try {
      const out = await suggestRun.send<{ suggestions?: Suggestion[]; offered?: number; suppressed?: boolean; error?: string }>(module, () =>
        fetch("/api/coach/remote/market/topic-groups/suggest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ module }) }));
      if (out.kind === "held" || out.kind === "skipped") return;
      if (out.kind === "refused") return say(out.body?.error ?? "Couldn't get suggestions. Try again.", true);
      const j = out.body;
      if (j.suppressed) return say("AI suggestions are off for this account right now.");
      const list = j.suggestions ?? [];
      if (list.length === 0) say(j.offered !== undefined && j.offered < 2 ? "Not enough topics raised on two or more calls to group yet." : "No topics look like the same thing in different words.");
      setDrafts(list.map((s) => ({ ...s, keep: s.members.map(() => true) })));
    } finally {
      setAsking(false);
    }
  };

  const accept = async (i: number) => {
    const d = drafts![i]!;
    const members = d.members.filter((_, k) => d.keep[k]);
    setDrafts((all) => all!.map((x, k) => (k === i ? { ...x, saving: true, error: undefined } : x)));
    try {
      const r = await sendJson("/api/coach/remote/market/topic-groups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ module, name: d.name, members, source: "ai_suggested" }) });
      const j = r.j as { error?: string };
      // No answer: the group may have been saved, so the list is read again before the draft says so (2026-12-24 sweep).
      if (!r.ok) { if (r.unknown) await load(); throw new Error(j.error ?? "Couldn't save the group."); }
      setDrafts((all) => all!.filter((_, k) => k !== i));
      await load();
      onChanged();
    } catch (e) {
      setDrafts((all) => all!.map((x, k) => (k === i ? { ...x, saving: false, error: errorText(e, "Couldn't save the group.") } : x)));
    }
  };

  // Reads the topics to pick from. Try again calls it with the open form, so a typed group name is kept.
  const loadCandidates = async (g: Group | null, f: Form) => {
    try {
      const q = new URLSearchParams({ candidates: "1", module, ...(g ? { editing: g.id } : {}) });
      const r = await fetch(`/api/coach/remote/market/topic-groups?${q}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { candidates?: Candidate[] };
      const list = j.candidates ?? [];
      const mine = new Set((g?.members ?? []).map(topicKey));
      setForm((x) => (x && x.editing === f.editing ? { ...x, failed: false, candidates: list, picked: new Set(list.filter((c) => mine.has(topicKey(c.name))).map((c) => c.name)) } : x));
    } catch {
      setForm((x) => (x && x.editing === f.editing ? { ...x, failed: true } : x));
    }
  };

  const openForm = async (g: Group | null) => {
    const f: Form = { editing: g?.id ?? null, name: g?.name ?? "", picked: new Set(), candidates: null, filter: "" };
    setForm(f);
    await loadCandidates(g, f);
  };

  const saveForm = async () => {
    if (!form) return;
    setForm({ ...form, saving: true, error: undefined });
    try {
      const r = await sendJson("/api/coach/remote/market/topic-groups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ module, name: form.name.trim(), members: [...form.picked], source: "manager", ...(form.editing ? { replaces: form.editing } : {}) }),
      });
      const j = r.j as { error?: string };
      if (!r.ok) { if (r.unknown) await load(); throw new Error(j.error ?? "Couldn't save the group."); }
      setForm(null);
      await load();
      onChanged();
    } catch (e) {
      setForm((x) => (x ? { ...x, saving: false, error: errorText(e, "Couldn't save the group.") } : x));
    }
  };

  const ungroup = async (id: string) => {
    // A note from an earlier ungroup goes, so a line about that one never stands over this one (sweep 2026-12-25).
    say(null);
    sayFailed(null);
    const r = await sendJson(`/api/coach/remote/market/topic-groups?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (r.unknown) {
      // The line says whether the list was read again: a failed read leaves the groups as they were, and the line
      // offers Try again, which reads the list and settles it (sweep 2026-12-25).
      const whenRead = "The server did not answer, so the group may have been ungrouped. The list was read again: check it before trying again.";
      const said = "The server did not answer, so the group may have been ungrouped, and the list could not be read again. Press Try again to read it, and check it before trying again.";
      if ((await load()) === true) return say(whenRead);
      sayFailed({ said, whenRead });
      return say(said, true);
    }
    if (!r.ok) return say((r.j as { error?: string }).error ?? "Couldn't ungroup. Try again.", true);
    await load();
    onChanged();
  };

  const noteFailed = failedNote !== null && note === failedNote.said;

  return (
    <section aria-label="Topic groups" className="rounded-xl border border-default bg-surface p-3">
      <UnsavedResult shown={!!drafts && drafts.length > 0} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-primary">Topic groups</h3>
          <p className="text-xs text-secondary">Topics that mean the same thing, counted as one. The AI suggests; nothing changes until you accept.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void openForm(null)} className="inline-flex items-center gap-1.5 rounded-lg border border-default px-2.5 py-1 text-xs font-medium text-primary">
            <Plus className="h-3.5 w-3.5" aria-hidden /> Make a group
          </button>
          <button type="button" onClick={() => void suggest()} disabled={asking || Boolean(suggestHold)} className="inline-flex items-center gap-1.5 rounded-lg border border-default px-2.5 py-1 text-xs font-medium text-primary disabled:opacity-60">
            {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden />} Suggest groups
          </button>
        </div>
      </div>

      {form && (
        <div role="form" aria-label={form.editing ? "Edit topic group" : "Make a topic group"} className="mt-3 rounded-lg border border-default p-2.5">
          <label className="block text-[10px] uppercase tracking-wide text-muted">
            Group name
            <input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-0.5 block w-full rounded border border-default bg-surface px-2 py-1 text-sm normal-case tracking-normal text-primary" />
          </label>
          {form.failed ? (
            <LoadFailedLine
              // Reads in place and keeps this line until the read answers, so a second failure says so (review round 42).
              onRetry={() => loadCandidates(groups?.find((x) => x.id === form.editing) ?? null, form)}
              className="mt-2 text-xs text-muted"
            >
              Couldn&apos;t load the topics.
            </LoadFailedLine>
          ) : !form.candidates ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading topics…</p>
          ) : form.candidates.length < 2 ? (
            <p className="mt-2 text-xs text-secondary">Not enough topics raised on two or more calls to group yet.</p>
          ) : (
            <>
              <input value={form.filter} onChange={(e) => setForm({ ...form, filter: e.target.value })} placeholder="Find a topic" aria-label="Find a topic" className="mt-2 block w-full rounded border border-default bg-surface px-2 py-1 text-xs text-primary" />
              <ul className="mt-2 flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                {form.candidates
                  .filter((c) => form.picked.has(c.name) || c.name.toLowerCase().includes(form.filter.trim().toLowerCase()))
                  .map((c) => (
                    <li key={c.name}>
                      <label className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5 text-xs text-primary">
                        <input
                          type="checkbox"
                          checked={form.picked.has(c.name)}
                          onChange={() => {
                            const next = new Set(form.picked);
                            if (next.has(c.name)) next.delete(c.name);
                            else next.add(c.name);
                            setForm({ ...form, picked: next });
                          }}
                        />
                        {c.name} <span className="tabular-nums text-muted">· {c.calls}</span>
                      </label>
                    </li>
                  ))}
              </ul>
            </>
          )}
          {form.error && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{form.error}</p>}
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={form.saving || form.picked.size < 2 || !form.name.trim()} onClick={() => void saveForm()} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">
              {form.saving ? "Saving…" : "Save group"}
            </button>
            <button type="button" onClick={() => setForm(null)} className="rounded-lg border border-default px-2.5 py-1 text-xs text-secondary">
              Cancel
            </button>
            {form.picked.size < 2 && <span className="self-center text-[10px] text-muted">Pick at least two topics.</span>}
          </div>
        </div>
      )}

      {/* The note whose read failed says the same and holds its own Try again (sweep 2026-12-25). */}
      {loadFailed && !noteFailed && (
        <LoadFailedLine onRetry={() => load()} className="mt-2 text-xs text-muted">
          {groups === null
            ? `Couldn't load the topic groups${loadErrorSuffix(loadReason, "the topic groups")}.`
            : `${loadReason ? `${loadReason} ` : "Couldn't refresh the topic groups. "}What is shown is from the last load and may be out of date.`}
        </LoadFailedLine>
      )}
      {/* Try again reads the list; a read that fails again says so on the line (sweep 2026-12-25). */}
      {note && noteFailed && (
        <LoadFailedLine onRetry={() => load()} className="mt-2 text-xs text-secondary">{note}</LoadFailedLine>
      )}
      {note && !noteFailed && (
        <p role={noteSaid?.alert ? "alert" : "status"} className="mt-2 text-xs text-secondary">{note}</p>
      )}
      {suggestHold && !asking && <p role="status" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{heldRunLine(suggestHold, SUGGEST_WHAT)}</p>}
      {suggestRun.freed === module && !suggestHold && !asking && <p role="alert" className="mt-2 text-xs text-amber-700 dark:text-amber-300">{freedRunLine(SUGGEST_WHAT)}</p>}

      {drafts && drafts.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Suggested groups">
          {drafts.map((d, i) => {
            const kept = d.keep.filter(Boolean).length;
            return (
              <li key={`${d.name}-${i}`} className="rounded-lg border border-default p-2.5">
                <label className="block text-[10px] uppercase tracking-wide text-muted">
                  Group name
                  <input value={d.name} maxLength={80} onChange={(e) => setDrafts((all) => all!.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} className="mt-0.5 block w-full rounded border border-default bg-surface px-2 py-1 text-sm normal-case tracking-normal text-primary" />
                </label>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {d.members.map((m, k) => (
                    <li key={m}>
                      <label className="inline-flex items-center gap-1 rounded-full border border-default px-2 py-0.5 text-xs text-primary">
                        <input type="checkbox" checked={d.keep[k]} onChange={() => setDrafts((all) => all!.map((x, j) => (j === i ? { ...x, keep: x.keep.map((v, q) => (q === k ? !v : v)) } : x)))} />
                        {m} <span className="tabular-nums text-muted">· {d.counts[k]}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                {d.error && <p role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">{d.error}</p>}
                <div className="mt-2 flex gap-2">
                  <button type="button" disabled={d.saving || kept < 2 || !d.name.trim()} onClick={() => void accept(i)} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50">
                    {d.saving ? "Saving…" : "Accept"}
                  </button>
                  <button type="button" onClick={() => setDrafts((all) => all!.filter((_, k) => k !== i))} className="rounded-lg border border-default px-2.5 py-1 text-xs text-secondary">
                    Skip
                  </button>
                  {kept < 2 && <span className="self-center text-[10px] text-muted">Keep at least two topics.</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {groups && groups.length > 0 && (
        <ul className="mt-3 space-y-1.5" aria-label="Groups in use">
          {groups.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="min-w-0">
                <span className="font-medium text-primary">{g.name}</span> <span className="text-muted">= {g.members.join(", ")}</span>
              </span>
              <span className="flex gap-3">
                <button type="button" onClick={() => void openForm(g)} className="text-secondary hover:underline" aria-label={`Edit ${g.name}`}>
                  Edit
                </button>
                <button type="button" onClick={() => void ungroup(g.id)} className="text-secondary hover:underline">
                  Ungroup
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
