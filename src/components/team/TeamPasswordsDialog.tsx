"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, KeyRound, X, Plus, Trash2, Copy, Check } from "lucide-react";
import { validateStrongPassword, PASSWORD_POLICY_TEXT } from "@/lib/auth/passwordPolicy";
import { useDialog } from "@/components/ui/useDialog";
import { sendJson } from "@/lib/http/fetchJson";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { useLatestOnly, SUPERSEDED } from "@/lib/hooks/useLatestOnly";
import { getJson, ServerSaid } from "@/lib/finance/getJson";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";

/**
 * Team passwords management (2026-08-21). Create/view/change/delete the titled shared credentials an admin hands
 * to new team members (the picked one is their first-login password). The secret is shown so the admin can
 * distribute it. All calls go to the admin-gated, service-role /api/team/passwords route.
 */

type TeamPassword = { id: string; title: string; secret: string; created_at: string };

export function TeamPasswordsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<TeamPassword[] | null>(null);
  // A failed read is not "no passwords yet" — that would invite creating a duplicate (2026-11-23 sweep).
  const [loadFailed, setLoadFailed] = useState(false);
  const [title, setTitle] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // Deleting asks first, on the row itself (audit 2026-12-15): it was one click on a small bin next to Copy, and a
  // deleted team password can't be brought back from here.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // The route's own sentence when it refused the read (getJson: a signed-out read says to sign in again); null for a
  // bare failure (supervisor round 5: the lines never said why).
  const [loadReason, setLoadReason] = useState<string | null>(null);

  // Only the newest read counts (cross-exam 2026-12-24): a Try again or a reload after a delete can overlap, and a
  // slower, older answer must neither put back a list from before the change nor clear the failure line.
  const latest = useLatestOnly();
  // The newest read, so a read that a newer one took over can wait for that one's answer.
  const latestRead = useRef<Promise<TeamPassword[] | null | typeof SUPERSEDED> | null>(null);
  // One read: the list it read, null when the read failed, or SUPERSEDED when a newer read took over.
  const readOnce = useCallback(async (): Promise<TeamPassword[] | null | typeof SUPERSEDED> => {
    const isLatest = latest();
    let body: { passwords?: TeamPassword[] } | null = null;
    let reason: string | null = null;
    try {
      body = await getJson<{ passwords?: TeamPassword[] }>("/api/team/passwords");
    } catch (e) {
      reason = e instanceof ServerSaid ? e.message : null;
    }
    if (!isLatest()) return SUPERSEDED;
    if (body) {
      setList(body.passwords ?? []);
      setLoadFailed(false);
      return body.passwords ?? [];
    }
    setLoadReason(reason);
    setLoadFailed(true);
    return null;
  }, [latest]);
  const load = useCallback((): Promise<TeamPassword[] | null | typeof SUPERSEDED> => {
    const p = readOnce();
    latestRead.current = p;
    return p;
  }, [readOnce]);
  // A read after a create with no answer: when a newer read took over (a Try again), its answer is the one used, so
  // "the list could not be read again" is never said over a read that worked (cross-exam round 37, D8).
  const recheck = useCallback(async (): Promise<TeamPassword[] | null> => {
    let r = await load();
    while (r === SUPERSEDED && latestRead.current) r = await latestRead.current;
    return r === SUPERSEDED ? null : r;
  }, [load]);

  useEffect(() => {
    if (!open) return;
    setTitle(""); setSecret(""); setError(null); setList(null); setLoadFailed(false);
    void load();
  }, [open, load]);

  // A team password whose create got no answer and is not in the list read again (round 36): while the title and
  // password are the ones sent, Create turns into a deliberate "Create again anyway" with its own reason line, so one
  // more press cannot make it twice by accident and the same true password can still be created (supervisor round 37, broken 2:
  // the only way out was to change it). Compared with the boxes now, so a change brings back Create. A ref latch stops
  // a double click before the re-render.
  // read: "absent" = the list read again does not have it; "unclear" = it was read, but the list before the create had
  // not loaded, so whether a match is new cannot be told; "failed" = it could not be read.
  const [unsure, setUnsure] = useState<{ key: string; read: "absent" | "unclear" | "failed" } | null>(null);
  const held = unsure !== null && unsure.key === JSON.stringify([title.trim(), secret]);
  const creatingRef = useRef(false);

  const dialogRef = useDialog(onClose, open);
  if (!open) return null;

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || creatingRef.current) return;
    if (!title.trim()) { setError("Give the team password a title."); return; }
    const check = validateStrongPassword(secret);
    if (!check.ok) { setError(check.error); return; }
    const sent = { title: title.trim(), secret };
    const same = (rows: TeamPassword[]) => rows.filter((p) => p.title.trim() === sent.title && p.secret === sent.secret).length;
    // Unknown when the list had not loaded, and then nothing counts as landed.
    const before = list ? same(list) : null;
    // Only boxes still holding what was sent are cleared: words typed while it saved stay.
    const clearSent = () => {
      setUnsure(null);
      setTitle((t) => (t.trim() === sent.title ? "" : t));
      setSecret((v) => (v === sent.secret ? "" : v));
    };
    creatingRef.current = true;
    setBusy(true); setError(null);
    try {
      const res = await sendJson("/api/team/passwords", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent),
      });
      // No answer: it may have been created. The list is read again: one more with this title and password means it
      // was; otherwise what was typed stays and Create waits until it changes.
      if (res.unknown) {
        const rows = await recheck();
        if (rows && before !== null && same(rows) > before) { clearSent(); return; }
        setUnsure({ key: JSON.stringify([sent.title, sent.secret]), read: rows === null ? "failed" : before === null ? "unclear" : "absent" });
        return;
      }
      setUnsure(null);
      if (!res.ok) { setError(res.j.error ?? "Couldn't create it."); return; }
      clearSent();
      await load();
    } catch { setError("Couldn't reach the server."); }
    finally { creatingRef.current = false; setBusy(false); }
  };

  // A failed delete puts the password back AND says so: reappearing silently read as a glitch, and an admin who looked
  // away believed it was gone (2026-12-15).
  const remove = async (id: string) => {
    setConfirmDelete(null);
    setError(null);
    const at = (list ?? []).findIndex((p) => p.id === id);
    const removed = at >= 0 ? list![at] : null;
    setList((l) => (l ?? []).filter((p) => p.id !== id));
    const res = await sendJson("/api/team/passwords", {
      method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      // The row goes back where it was before the reload is asked for. If that reload fails, the kept list is said to be
      // "from the last load", so it must not be missing a password the server just refused to delete (cross-examination
      // 2026-12-24).
      if (removed) {
        setList((l) => {
          if (!l || l.some((p) => p.id === id)) return l;
          const next = [...l];
          next.splice(Math.min(at, next.length), 0, removed);
          return next;
        });
      }
      setError(res.j.error ?? "Couldn't delete that team password. It's still active.");
      void load();
      return;
    }
    // A read that started before the delete committed (a Try again, say) can answer with the row still in it. Take the
    // row out again and read once more, so that older answer is the one dropped (cross-exam round 5).
    setList((l) => (l ? l.filter((p) => p.id !== id) : l));
    void load();
  };

  // A blocked clipboard used to do nothing at all; the admin then pasted whatever was on it before.
  const copy = async (p: TeamPassword) => {
    try {
      await navigator.clipboard.writeText(p.secret);
      setCopied(p.id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError("Your browser blocked copying. Select the password and copy it by hand.");
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60" onClick={() => dialogRef.requestClose()}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Team passwords" className="w-full max-w-lg rounded-2xl border border-default bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-brand" aria-hidden />
            <h2 className="text-sm font-semibold text-primary">Team passwords</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-primary"><X className="w-4 h-4" aria-hidden /></button>
        </div>
        <p className="text-[11px] text-muted mb-4 leading-relaxed">
          A shared password you hand to a new team member. When you add them as a new user, this becomes their
          first-login password — they set their own right after. You can keep several (titled), change, or delete them.
        </p>

        {/* Create */}
        <form onSubmit={create} className="rounded-xl border border-default bg-surface-raised p-3 mb-4 space-y-2">
          <div className="flex gap-2">
            <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (e.g. Sales Team)" maxLength={80}
              className="flex-1 rounded-lg bg-base border border-default px-3 py-2 text-xs text-primary placeholder:text-muted" />
          </div>
          <div className="flex gap-2">
            <input aria-label="Password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Password" maxLength={200}
              className="flex-1 rounded-lg bg-base border border-default px-3 py-2 text-xs font-mono text-primary placeholder:text-muted" />
            <button type="submit" disabled={busy}
              className="inline-flex items-center gap-1.5 text-xs font-semibold bg-ember-400 text-[#09090B] px-3 py-2 rounded-lg disabled:opacity-50 hover:bg-ember-300 transition-colors">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Plus className="w-3.5 h-3.5" aria-hidden />}
              {held ? "Create again anyway" : "Create"}
            </button>
          </div>
          <p className="text-[10px] text-muted">{PASSWORD_POLICY_TEXT}</p>
          {held && (
            <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
              {unsure?.read === "absent"
                ? "The server did not answer, and this team password is not in the list read again, so it was probably not created. Press Create again anyway to create it."
                : unsure?.read === "unclear"
                  ? "The server did not answer, so this team password may have been created. Check the list below: pressing Create again anyway makes a second one if it went."
                  : "The server did not answer, so this team password may have been created, and the list could not be read again. Check the list in a moment: pressing Create again anyway makes a second one if it went."}
            </p>
          )}
          {error && <p role="alert" className="text-[11px] text-rose-400">{error}</p>}
        </form>

        {/* List. A reload that fails after a create or delete keeps the list it last read and says so (2026-12-24);
            only a first read that fails replaces it. */}
        {loadFailed && list !== null && (
          <LoadFailedLine onRetry={() => load()} className="text-[11px] text-muted pb-2">{loadReason ? `${loadReason} ` : "Couldn't refresh the list. "}What is shown is from the last load and may be out of date.</LoadFailedLine>
        )}
        {loadFailed && list === null ? (
          <LoadFailedLine onRetry={() => load()} className="justify-center text-[11px] text-muted py-6">Couldn&apos;t load the team passwords{loadErrorSuffix(loadReason, "the team passwords")}.</LoadFailedLine>
        ) : list === null ? (
          <div className="flex items-center gap-2 text-[11px] text-muted py-6 justify-center"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Loading…</div>
        ) : list.length === 0 ? (
          <p className="text-[11px] text-muted py-6 text-center">No team passwords yet — create one above.</p>
        ) : (
          <div className="rounded-xl border border-default divide-y divide-default overflow-hidden">
            {list.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs text-primary truncate">{p.title}</p>
                  <p className="text-[11px] font-mono text-secondary truncate">{p.secret}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={() => void copy(p)} title="Copy password"
                    className="inline-flex items-center gap-1 text-[10px] text-secondary hover:text-primary border border-default rounded px-2 py-1 transition-colors">
                    {copied === p.id ? <Check className="w-3 h-3 text-emerald-400" aria-hidden /> : <Copy className="w-3 h-3" aria-hidden />}
                    {copied === p.id ? "Copied" : "Copy"}
                  </button>
                  {confirmDelete === p.id ? (
                    <>
                      <span className="text-[10px] text-secondary">Delete it?</span>
                      <button type="button" onClick={() => void remove(p.id)}
                        className="text-[10px] font-semibold text-rose-400 border border-rose-400/40 rounded px-2 py-1">
                        Delete
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(null)}
                        className="text-[10px] text-secondary hover:text-primary border border-default rounded px-2 py-1">
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setConfirmDelete(p.id)} title="Delete" aria-label={`Delete ${p.title}`}
                      className="text-muted hover:text-rose-400 border border-default hover:border-rose-400/40 rounded px-2 py-1 transition-colors">
                      <Trash2 className="w-3 h-3" aria-hidden />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
