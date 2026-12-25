"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { sendJson } from "@/lib/http/fetchJson";
import { ACTION_KIND_WORD, AGENT_ACTION_KINDS, type AgentActionKind, type AgentPolicy } from "@/lib/coach/remote/engage/agentPolicy";

/**
 * C-PLAT-03: the company's agent policy, inside Engage → Agents. A company admin picks, for each action an agent
 * can take, whether agents may take it, take it only after the agent owner approves the run (the existing approval step), or not
 * at all. Managers who are not company admins see the policy, read-only, so they know what their agents may do.
 *
 * Every state is said: loading; a failed read held behind Try again (which only reads); a save with no answer held
 * until a read shows whether it landed, offering "Save again anyway" only after a read that worked shows it didn't.
 * The admin's choices are never reset by a re-read while they differ from what is saved.
 *
 * A save that answers shows the policy the server answered with (review round 44): a re-read after it that failed left
 * "Saved" beside "Not saved yet.". `onPolicy` hands each policy read (or "unread" when none could be) to the Agents list,
 * so its cards say how the policy limits each agent from this one read, never a second one.
 */
type Choice = "allow" | "approval" | "block";
type Policy = { blocked: AgentActionKind[]; approval: AgentActionKind[]; setAt: string | null; setBy: string | null };
type Loaded = { policy: Policy | null; canManage: boolean };
type Draft = Record<AgentActionKind, Choice>;

const CHOICE_WORD: Record<Choice, string> = { allow: "Allowed", approval: "Waits for the owner's approval", block: "Not allowed" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function draftOf(p: Policy | null): Draft {
  return Object.fromEntries(AGENT_ACTION_KINDS.map((k) => [k, p?.blocked.includes(k) ? "block" : p?.approval.includes(k) ? "approval" : "allow"])) as Draft;
}
/** The lists a draft sends, in the fixed order (the route keeps the same order, so a read can be compared). */
function listsOf(d: Draft) {
  return { blocked: AGENT_ACTION_KINDS.filter((k) => d[k] === "block"), approval: AGENT_ACTION_KINDS.filter((k) => d[k] === "approval") };
}
const keyOf = (l: { blocked: string[]; approval: string[] }) => JSON.stringify([[...l.blocked].sort(), [...l.approval].sort()]);

export function AgentPolicyPanel({ onPolicy }: { onPolicy?: (policy: AgentPolicy | null | "unread") => void } = {}) {
  const onPolicyRef = useRef(onPolicy);
  useEffect(() => {
    onPolicyRef.current = onPolicy;
  }, [onPolicy]);
  const [read, setRead] = useState<"loading" | "failed" | Loaded>("loading");
  // A re-read that failed over a policy already shown: it stays, with a notice (and Save waits until a read works).
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  // What the last read showed as saved, for load's "is the draft still untouched?" check (render reads `read` instead).
  const savedKey = useRef<string | null>(null);
  // Whether a policy has ever been shown, so a failed re-read never tells the Agents list the policy is unknown.
  const shownOnce = useRef(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  // A save with no answer: what was sent and the policy's time before it. "failed" = the read since then failed too.
  const [unsure, setUnsure] = useState<{ sent: string; before: string | null; read: "absent" | "failed" } | null>(null);

  /** Show a policy the server gave (a read, or a save's answer). */
  const apply = useCallback((loaded: Loaded) => {
    setRead(loaded);
    setRefreshFailed(false);
    const fresh = draftOf(loaded.policy);
    // The admin's unsaved choices stay: a draft is replaced only when it still matches what was saved before.
    const prevSaved = savedKey.current;
    savedKey.current = keyOf(listsOf(fresh));
    setDraft((cur) => (!cur || keyOf(listsOf(cur)) === prevSaved ? fresh : cur));
    shownOnce.current = true;
    onPolicyRef.current?.(loaded.policy);
  }, []);

  /** One read. Returns what it read, or null when it failed (the panel says so). Never writes. */
  const load = useCallback(async (): Promise<Loaded | null> => {
    try {
      const r = await fetch("/api/coach/remote/agents/policy", { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as { policy?: Policy | null; canManage?: boolean; error?: string } | null;
      if (!r.ok || !j || !("policy" in j)) throw new Error(j?.error ?? String(r.status));
      const loaded: Loaded = { policy: j.policy ?? null, canManage: j.canManage === true };
      apply(loaded);
      return loaded;
    } catch {
      setRead((prev) => (prev === "loading" || prev === "failed" ? "failed" : prev));
      // Never read at all: the Agents list says once that the policy is unknown (a policy already shown stays).
      if (!shownOnce.current) onPolicyRef.current?.("unread");
      setRefreshFailed(true);
      return null;
    }
  }, [apply]);
  useEffect(() => {
    void load();
  }, [load]);

  /** After a save with no answer: a read that worked says whether it landed; a failed one keeps the save held. */
  const settle = (loaded: Loaded | null, sent: string, before: string | null): "saved" | "absent" | "failed" => {
    if (!loaded) return "failed";
    const p = loaded.policy;
    return p && p.setAt !== before && keyOf(p) === sent ? "saved" : "absent";
  };
  const recheck = async () => {
    if (!unsure) return load();
    const loaded = await load();
    const out = settle(loaded, unsure.sent, unsure.before);
    if (out === "saved") {
      setUnsure(null);
      setOk("Saved. The server was slow to answer, but the policy read again shows your choices.");
    } else setUnsure({ ...unsure, read: out });
    return loaded;
  };

  if (read === "loading") return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading your company&apos;s agent policy…</p>;
  if (read === "failed" || !draft) return <LoadFailedLine onRetry={() => load()} className="text-xs text-secondary">Couldn&apos;t load your company&apos;s agent policy.</LoadFailedLine>;

  const lists = listsOf(draft);
  const sentNow = keyOf(lists);
  const dirty = sentNow !== keyOf(listsOf(draftOf(read.policy)));
  const held = unsure !== null && unsure.sent === sentNow;

  const save = async (anyway = false) => {
    if (savingRef.current || refreshFailed || (held && !(anyway && unsure?.read === "absent"))) return;
    savingRef.current = true;
    setSaving(true);
    setErr(null);
    setOk(null);
    const before = read.policy?.setAt ?? null;
    try {
      const r = await sendJson("/api/coach/remote/agents/policy", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(lists) });
      if (r.ok) {
        setUnsure(null);
        // The route answers with the policy it saved: that is what is now saved, shown at once (review round 44).
        const saved = (r.j as { policy?: Policy | null } | null)?.policy;
        if (saved && typeof saved === "object") apply({ policy: saved, canManage: read.canManage });
        else await load();
        setOk("Saved. Agents follow it from their next run.");
        return;
      }
      if (r.unknown) {
        const loaded = await load();
        const out = settle(loaded, sentNow, before);
        if (out === "saved") {
          setUnsure(null);
          setOk("Saved. The server was slow to answer, but the policy read again shows your choices.");
        } else setUnsure({ sent: sentNow, before, read: out });
        return;
      }
      setErr((r.j as { error?: string }).error ?? "Couldn't save the agent policy.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const { policy, canManage } = read;
  return (
    <section aria-label="Company agent policy" className="space-y-2 rounded-xl border border-default bg-surface p-3">
      <h3 className="flex items-center gap-1.5 font-semibold text-primary"><ShieldCheck className="h-4 w-4 text-brand" aria-hidden /> Company agent policy</h3>
      <p className="text-secondary">
        A company admin decides what every agent in the company may do: an action can be allowed, wait for the agent owner&apos;s approval on every run whatever the agent&apos;s own setting, or not be allowed at all (the run skips it and says why).
        {policy?.setAt ? ` Set ${new Date(policy.setAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.` : " No limits are set yet: each agent does what its maker chose."}
      </p>
      {refreshFailed && !(held && unsure?.read === "failed") && <LoadFailedLine onRetry={() => recheck()} className="text-amber-700 dark:text-amber-300">The policy could not be read again. What is shown is from the last load and may be out of date, so saving waits until it reads.</LoadFailedLine>}
      <ul className="space-y-1">
        {AGENT_ACTION_KINDS.map((k) => (
          <li key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default px-2 py-1">
            <span className="text-primary">{cap(ACTION_KIND_WORD[k])}</span>
            {canManage ? (
              <select aria-label={`Agents may ${ACTION_KIND_WORD[k]}`} value={draft[k]} disabled={saving} onChange={(e) => { const v = e.currentTarget.value as Choice; setDraft((d) => (d ? { ...d, [k]: v } : d)); setOk(null); }} className="rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary">
                {(["allow", "approval", "block"] as const).map((c) => <option key={c} value={c}>{CHOICE_WORD[c]}</option>)}
              </select>
            ) : (
              <span className={draft[k] === "block" ? "text-amber-700 dark:text-amber-300" : "text-secondary"}>{CHOICE_WORD[draft[k]]}</span>
            )}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={saving || !dirty || held || refreshFailed} onClick={() => void save()} className="rounded-lg bg-brand px-3 py-1 font-semibold text-black disabled:opacity-50">
            {saving ? "Saving…" : "Save the policy"}
          </button>
          {dirty && !saving && <span className="text-muted">Not saved yet.</span>}
        </div>
      ) : (
        <p className="text-muted">Only a company admin can change it.</p>
      )}
      {held && unsure?.read === "absent" && (
        <p role="alert" className="text-amber-700 dark:text-amber-300">
          The server did not answer, and the policy read again does not show your choices, so it was not saved.{" "}
          <button type="button" disabled={saving} onClick={() => void save(true)} className="font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50">Save again anyway</button>
        </p>
      )}
      {held && unsure?.read === "failed" && (
        <LoadFailedLine onRetry={() => recheck()} className="text-amber-700 dark:text-amber-300">The server did not answer, so the policy may have been saved, and it could not be read again to check. Saving waits until it reads.</LoadFailedLine>
      )}
      {err && <p role="alert" className="text-amber-700 dark:text-amber-300">{err}</p>}
      {ok && <p role="status" className="text-secondary">{ok}</p>}
    </section>
  );
}
