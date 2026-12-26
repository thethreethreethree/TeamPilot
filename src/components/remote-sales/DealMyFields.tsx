"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Lock, Plus, X } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { readAgainShows, sendJson } from "@/lib/http/fetchJson";
import { namingSignedOut } from "@/lib/http/signedOut";
import { draftOf, MAX_PERSONAL_FIELDS, PERSONAL_TYPES, TYPE_WORD, type PersonalField, type PersonalType, type PersonalValue } from "@/lib/coach/remote/revenue/personalFields";

/**
 * My fields (0600; Gong gap C-DEAL-63, "Add any additional fields you want, they will be visible only to you. Add /
 * Remove Fields"). On a deal's page: fields a person adds for themselves — a name and a type (text, yes / no, number,
 * date) — and their own value on this deal. The list is theirs on every deal; only they see it (owner-only RLS), not
 * their manager, exports, agents, Ask or the AI.
 *
 * A save is one press with its own key. A press with no answer is held: the panel reads back whether that key was saved;
 * a press shows "… again anyway" only after a read that worked shows it wasn't, and sends the same key, so it can never
 * land twice. A failed read-back keeps it held behind Try again, which only reads (sweep 2026-12-25). Typed values and a
 * typed field name are never cleared by a reload or a failure.
 */
type Data = { available: boolean; listId?: number | null; fields?: PersonalField[]; values?: PersonalValue[] };
type Body =
  | { action: "add"; key: string; base: number | null; name: string; type: PersonalType }
  | { action: "remove"; key: string; base: number | null; fieldId: string }
  | { action: "write"; key: string; fieldId: string; value: string | number | boolean }
  | { action: "clear"; key: string; fieldId: string };
type Unkeyed = Body extends infer B ? (B extends Body ? Omit<B, "key"> : never) : never;
type Pending = { body: Body; read: "checking" | "absent" | "failed" };
const field = "rounded-lg border border-default bg-base px-2 py-1 text-xs text-primary";
const newKey = () => crypto.randomUUID();
const AGAIN: Record<Body["action"], string> = { add: "Add field again anyway", remove: "Remove again anyway", write: "Save again anyway", clear: "Clear again anyway" };
const DONE: Record<Body["action"], string> = { add: "Field added.", remove: "Field removed.", write: "Saved.", clear: "Cleared." };
// What a typed value saves as, written the way it reads back: "1,000" saves 1000 and reads back "1000", so it counts as
// saved and Save does not light up to send it again (review round 47).
function typedAs(type: PersonalType, draft: string): string {
  const t = draft.trim();
  if (type !== "number" || t === "") return t;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? String(n) : t;
}

export function DealMyFields({ dealId }: { dealId: string }) {
  const url = `/api/coach/remote/prospects/${dealId}/my-fields`;
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  // A read refused for the sign-in, in the one sentence other panels use (review round 47): the line said only
  // "Couldn't load your own fields.", and Try again cannot work while signed out. With the sentence, LoadFailedLine
  // offers Sign in (or Enter the code) beside it.
  const [signInWhy, setSignInWhy] = useState<string | null>(null);
  // Only what the person typed; a field not typed in shows its saved value.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [type, setType] = useState<PersonalType>("text");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ text: string; alert: boolean } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (r.status === 401) {
        const why = namingSignedOut(401, await r.json().catch(() => null)) as { error?: unknown } | null;
        setSignInWhy(typeof why?.error === "string" && why.error ? why.error : null);
        throw new Error("401");
      }
      if (!r.ok) throw new Error(String(r.status));
      setData((await r.json()) as Data);
      setFailed(false);
      setSignInWhy(null);
    } catch (e) {
      if (!(e instanceof Error && e.message === "401")) setSignInWhy(null);
      setFailed(true);
      throw new Error("load");
    }
  }, [url]);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  // After a save landed: a typed value or name still equal to what was sent is now the saved one, so it is let go.
  const settle = (b: Body) => {
    if (b.action === "add") setName((n) => (n.trim() === b.name ? "" : n));
    if (b.action === "write" || b.action === "clear") {
      setDrafts((d) => {
        const sent = b.action === "write" ? String(b.value === true ? "yes" : b.value === false ? "no" : b.value) : "";
        const type = data?.fields?.find((f) => f.id === b.fieldId)?.type ?? "text";
        if (typedAs(type, d[b.fieldId] ?? "") !== sent) return d;
        const { [b.fieldId]: _drop, ...rest } = d;
        void _drop;
        return rest;
      });
    }
  };

  // `retry`: Try again on a failed check keeps its line up while it reads, so a second failure says so.
  const readBack = async (b: Body, retry = false) => {
    if (!retry) setPending({ body: b, read: "checking" });
    const shows = await readAgainShows(`${url}?key=${b.key}`, (j: { landed?: boolean }) => j.landed === true);
    if (shows === null) return setPending({ body: b, read: "failed" });
    if (!shows) return setPending({ body: b, read: "absent" });
    setPending(null);
    settle(b);
    setMsg({ text: `It did go through. ${DONE[b.action]}`, alert: false });
    await load().catch(() => undefined);
  };

  const send = async (b: Body) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const r = await sendJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
      if (r.unknown) return await readBack(b);
      setPending(null);
      if (r.j?.changed) {
        await load().catch(() => undefined);
        return setMsg({ text: String(r.j.error ?? "Your fields changed since you opened them."), alert: true });
      }
      if (!r.ok) return setMsg({ text: String(r.j?.error ?? "Couldn't save that."), alert: true });
      settle(b);
      setMsg({ text: DONE[b.action], alert: false });
      await load().catch(() => undefined);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // A held press is sent again with its own key; any other press makes a new one.
  const press = (b: Unkeyed, same: (p: Body) => boolean) => {
    const held = pending?.read === "absent" && same(pending.body) ? pending.body : null;
    void send(held ?? ({ ...b, key: newKey() } as Body));
  };
  const isHeld = (same: (p: Body) => boolean) => pending?.read === "absent" && same(pending.body);
  const holding = !!pending && pending.read !== "absent";

  if (!data) {
    if (failed) return <LoadFailedLine onRetry={() => load()}>{signInWhy ? `Couldn't load your own fields. ${signInWhy}` : "Couldn't load your own fields."}</LoadFailedLine>;
    return <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Loading your fields…</p>;
  }
  if (!data.available) return null;
  const fields = data.fields ?? [];
  const values = data.values ?? [];
  const base = data.listId ?? null;
  const addSame = (p: Body) => p.action === "add" && p.name === name.trim() && p.type === type;
  const full = fields.length >= MAX_PERSONAL_FIELDS;

  return (
    <div>
      <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted"><Lock className="h-3 w-3" aria-hidden /> My fields</p>
      <p className="mb-2 text-[11px] text-muted">Only you see these in EloState, on every deal you open: not your manager, agents or the AI. If an admin makes a copy of a customer&apos;s data for that customer, a value you typed here that names them is in it; the names of your fields are not.</p>
      {failed && <LoadFailedLine onRetry={() => load()} className="mb-1 text-xs text-amber-700 dark:text-amber-300">{signInWhy ? `The last refresh did not finish. What is shown is from the last load. ${signInWhy}` : "The last refresh did not finish. What is shown is from the last load."}</LoadFailedLine>}
      {fields.length === 0 ? (
        <p className="text-xs text-secondary">No fields yet. Add one below: a name and a type.</p>
      ) : (
        <ul className="divide-y divide-default rounded-lg border border-default text-xs">
          {fields.map((f) => {
            const saved = values.find((v) => v.fieldId === f.id)?.value ?? null;
            const draft = drafts[f.id] ?? draftOf(saved);
            const writeSame = (p: Body) => p.action === "write" && p.fieldId === f.id && String(p.value === true ? "yes" : p.value === false ? "no" : p.value) === typedAs(f.type, draft);
            const clearSame = (p: Body) => p.action === "clear" && p.fieldId === f.id;
            const removeSame = (p: Body) => p.action === "remove" && p.fieldId === f.id;
            const typed = typedAs(f.type, draft);
            const changed = typed !== "" && typed !== draftOf(saved);
            const okNumber = f.type !== "number" || Number.isFinite(Number(draft.replace(/,/g, "")));
            const label = `${f.name} (${TYPE_WORD[f.type].toLowerCase()})`;
            const set = (v: string) => setDrafts((d) => ({ ...d, [f.id]: v }));
            return (
              <li key={f.id} className="flex flex-wrap items-center gap-2 p-2">
                <span className="min-w-[7rem] font-semibold text-primary">{f.name}</span>
                {f.type === "text" ? (
                  <input value={draft} onChange={(e) => set(e.currentTarget.value)} maxLength={500} aria-label={label} className={`${field} min-w-0 flex-1`} />
                ) : f.type === "yes_no" ? (
                  <select value={draft} onChange={(e) => set(e.currentTarget.value)} aria-label={label} className={field}>
                    <option value="">—</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                ) : (
                  <input type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={draft} onChange={(e) => set(e.currentTarget.value)} aria-label={label} className={field} />
                )}
                <button
                  type="button"
                  disabled={busy || holding || (!isHeld(writeSame) && (!changed || !okNumber))}
                  onClick={() => press({ action: "write", fieldId: f.id, value: f.type === "number" ? Number(draft.replace(/,/g, "")) : f.type === "yes_no" ? draft === "yes" : draft.trim() }, writeSame)}
                  className="rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"
                >
                  {isHeld(writeSame) ? AGAIN.write : "Save"}
                </button>
                {saved && (
                  <button type="button" disabled={busy || holding} onClick={() => press({ action: "clear", fieldId: f.id }, clearSame)} className="px-1 text-muted hover:text-primary disabled:opacity-50">
                    {isHeld(clearSame) ? AGAIN.clear : "Clear"}
                  </button>
                )}
                <button type="button" disabled={busy || holding} onClick={() => press({ action: "remove", base, fieldId: f.id }, removeSame)} aria-label={`Remove the field ${f.name}`} className="ml-auto inline-flex items-center gap-0.5 px-1 text-muted hover:text-primary disabled:opacity-50">
                  {isHeld(removeSame) ? AGAIN.remove : <><X className="h-3 w-3" aria-hidden /> Remove field</>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={40} placeholder="New field name" aria-label="New field name" className={`${field} min-w-0 flex-1`} />
        <select value={type} onChange={(e) => setType(e.currentTarget.value as PersonalType)} aria-label="New field type" className={field}>
          {PERSONAL_TYPES.map((t) => <option key={t} value={t}>{TYPE_WORD[t]}</option>)}
        </select>
        <button
          type="button"
          disabled={busy || holding || full || (!isHeld(addSame) && name.trim().length < 1)}
          onClick={() => press({ action: "add", base, name: name.trim(), type }, addSame)}
          className="inline-flex items-center gap-1 rounded-lg border border-default px-2 py-1 text-primary disabled:opacity-50"
        >
          <Plus className="h-3 w-3" aria-hidden /> {isHeld(addSame) ? AGAIN.add : "Add field"}
        </button>
      </div>
      {full && <p className="mt-1 text-[11px] text-muted">You have {MAX_PERSONAL_FIELDS} fields, the most there can be. Remove one to add another.</p>}
      {pending?.read === "checking" && <p role="status" className="mt-1 text-xs text-secondary">The server did not answer, so this may have gone through. Checking…</p>}
      {pending?.read === "failed" && (
        <LoadFailedLine onRetry={() => readBack(pending.body, true)} className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, so this may have gone through, and it could not be checked. Try again only checks; nothing is saved twice.
        </LoadFailedLine>
      )}
      {pending?.read === "absent" && (
        <p role="status" className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          The server did not answer, and a check just now shows it was not saved. Press {AGAIN[pending.body.action]} to send it once more.
        </p>
      )}
      {msg && <p role={msg.alert ? "alert" : "status"} className={`mt-1 text-xs ${msg.alert ? "text-amber-700 dark:text-amber-300" : "text-secondary"}`}>{msg.text}</p>}
    </div>
  );
}
