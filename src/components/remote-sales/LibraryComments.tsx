"use client";

import { useEffect, useState } from "react";

/**
 * Teammates comment on a call in the Library (gap C-ENAB-41, "review and comment on each others' calls"; founder
 * revision 2026-12-13: "learn from other reps"). Read and written through /api/coach/remote/library/[itemId]/comments,
 * which allows exactly who may play the item. A comment is said once — there is no edit or delete — so the box says so.
 */
type Comment = { id: string; body: string; createdAt: string; author: string; mine: boolean };
const MAX = 1000;
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

export function LibraryComments({ itemId }: { itemId: string }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Comment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || list) return;
    let live = true;
    setFailed(false);
    fetch(`/api/coach/remote/library/${itemId}/comments`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const w = (await r.json()) as { comments?: unknown };
        if (!Array.isArray(w.comments)) throw new Error("bad shape");
        return w.comments as Comment[];
      })
      .then((c) => { if (live) setList(c); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [open, list, itemId]);

  const send = async () => {
    const text = draft.trim();
    if (!text || text.length > MAX || saving) return;
    setSaving(true);
    setSaveError(null);
    const r = await fetch(`/api/coach/remote/library/${itemId}/comments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: text }),
    }).catch(() => null);
    const w = r ? ((await r.json().catch(() => null)) as { comment?: Comment; error?: string } | null) : null;
    setSaving(false);
    if (!r?.ok || !w?.comment) {
      setSaveError(w?.error ?? "The comment couldn't be saved.");
      return;
    }
    const added = w.comment;
    setList((l) => [...(l ?? []), added]);
    setDraft("");
  };

  const count = list?.length ?? 0;
  return (
    <div className="mt-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="text-brand hover:underline">
        {open ? "Hide comments" : list ? `Comments (${count})` : "Comments"}
      </button>
      {open && (
        <div className="mt-1.5 space-y-1.5 rounded-lg border border-default bg-base p-2">
          {!list && !failed && <p className="text-muted">Loading…</p>}
          {failed && <p role="alert" className="text-amber-700 dark:text-amber-400">The comments couldn&apos;t be loaded.</p>}
          {list && list.length === 0 && <p className="text-muted">No comments yet. Say what worked, or what you would try.</p>}
          {list?.map((c) => (
            <div key={c.id} className="leading-snug">
              <p className="text-muted">
                <span className="font-semibold text-secondary">{c.mine ? "You" : c.author}</span>
                {when(c.createdAt) && <span> · {when(c.createdAt)}</span>}
              </p>
              <p className="whitespace-pre-wrap text-primary">{c.body}</p>
            </div>
          ))}
          {list && (
            <form
              onSubmit={(e) => { e.preventDefault(); void send(); }}
              className="space-y-1 border-t border-default pt-1.5"
            >
              <label className="sr-only" htmlFor={`comment-${itemId}`}>Add a comment</label>
              <textarea
                id={`comment-${itemId}`}
                value={draft}
                maxLength={MAX}
                rows={2}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add a comment for the rep and the team"
                className="w-full rounded-md border border-default bg-surface p-1.5 text-primary"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Comments can&apos;t be edited or deleted once posted.</span>
                <button type="submit" disabled={saving || draft.trim().length === 0} className="rounded-lg bg-brand px-2 py-1 font-semibold text-black disabled:opacity-50">
                  {saving ? "Posting…" : "Post"}
                </button>
              </div>
              {saveError && <p role="alert" className="text-amber-700 dark:text-amber-400">{saveError}</p>}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
