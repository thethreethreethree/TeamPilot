"use client";

import { useCallback, useRef, useState } from "react";
import Modal from "./Modal";
import LoadFailedLine from "./LoadFailedLine";

/**
 * Ask the person for one or more values in the product's own dialog, in place of window.prompt (2026-12-15).
 *
 * window.prompt is drawn by the browser, not the product, can't show a field label or say what's wrong with an answer
 * before it is sent, and cannot hold two related answers at once (an inventory change and its reason were two prompts in
 * a row, and a wrong first answer was only reported after both). This dialog keeps every field on one form, checks each
 * on submit, and says what to fix next to the field. Escape, focus and the backdrop come from <Modal>.
 *
 *   const [ask, dialog] = usePromptDialog();
 *   const v = await ask({ title: "Dispose asset", fields: [{ name: "proceeds", label: "Proceeds", defaultValue: "0" }] });
 *   if (!v) return; // cancelled
 *   ...render {dialog} once in the component
 */
export type PromptField = {
  name: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  inputMode?: "text" | "decimal" | "numeric";
  /** Returns a sentence saying what to fix, or null when the value is acceptable. */
  validate?: (value: string) => string | null;
};

export type PromptRequest = {
  title: string;
  /**
   * What the question is about, when the title alone does not say (two assets can share a name). The values of a submit
   * that got no answer come back only for the same key; without one, the title is used.
   */
  key?: string;
  description?: string;
  fields: PromptField[];
  submitLabel?: string;
  /**
   * The write the answers are for, run while the dialog stays open, so a failure never throws away what was typed
   * (cross-exam round 30: the dialog closed before the request and a refusal had nowhere to put the values back).
   * true: done, the dialog closes. false: refused, it stays open with the values. "unsure": no answer, so it may be done;
   * the dialog closes and the values come back the next time the same question opens, with the submit button off until
   * a field is changed, so one press never repeats a write that may already have landed. "absent": no answer, but a read
   * that worked shows it did not land, so the values come back with "… again anyway" on the button. While a submit runs
   * the dialog cannot be closed: its outcome always has somewhere to go.
   */
  submit?: (values: Record<string, string>) => Promise<boolean | "unsure" | "absent">;
  /**
   * Reads whether values whose submit got no answer landed: true when a read shows they did, false when a read that
   * worked shows they did not, null when the read failed. With it, a held question has Try again, which settles the hold
   * without changing a value (sweep 2026-12-25: the only way out was to change a value, and the person may want the same
   * one). Without it, the button stays off for those same values.
   */
  recheck?: (values: Record<string, string>) => Promise<boolean | null>;
};

const UNSURE_FILLED =
  "Filled in from your last try, which got no answer and may have gone through. Check it first: the button stays off for these same values, so it is not done twice.";
const unsureRecheck = (label: string) =>
  `Filled in from your last try, which got no answer and may have gone through. ${label} waits until Try again reads whether it did, so it is not done twice.`;
const absentFilled = (label: string) =>
  `Filled in from your last try, which got no answer. A read afterwards did not show it, so it probably did not go through: ${label} again anyway sends it.`;

type Open = PromptRequest & { resolve: (v: Record<string, string> | null) => void };

const memoryKey = (r: PromptRequest) => r.key ?? r.title;

export function usePromptDialog(): [(req: PromptRequest) => Promise<Record<string, string> | null>, React.ReactNode] {
  const [open, setOpen] = useState<Open | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // Refilled from a submit that got no answer: "unsure" keeps the submit button off (until a read settles it, or a field
  // changes); "absent" means a read that worked did not show it, so the button says "again anyway".
  const [hold, setHold] = useState<"unsure" | "absent" | null>(null);
  const held = hold === "unsure";
  const openRef = useRef<Open | null>(null);
  // The values of a submit that got no answer, by question key, offered back when that question opens again.
  const unsureRef = useRef(new Map<string, { values: Record<string, string>; read: "unsure" | "absent" }>());

  const ask = useCallback(
    (req: PromptRequest) =>
      new Promise<Record<string, string> | null>((resolve) => {
        // A second ask while one is open answers the first as cancelled, so no caller waits forever. The same question
        // asked again while open keeps what is typed in it (cross-exam round 30).
        const same = openRef.current !== null && memoryKey(openRef.current) === memoryKey(req);
        openRef.current?.resolve(null);
        const next = { ...req, resolve };
        openRef.current = next;
        if (!same) {
          const back = unsureRef.current.get(memoryKey(req));
          setValues(Object.fromEntries(req.fields.map((f) => [f.name, back?.values[f.name] ?? f.defaultValue ?? ""])));
          setErrors({});
          setHold(back !== undefined && req.fields.length > 0 ? back.read : null);
        }
        setBusy(false);
        setOpen(next);
      }),
    [],
  );

  // Cancel, Escape and the backdrop do nothing while a submit runs (cross-exam round 31: closing mid-submit threw away a
  // refusal's values and forgot an unanswered write).
  const dismiss = () => {
    if (!busy) finish(null);
  };

  const finish = (v: Record<string, string> | null) => {
    const cur = openRef.current;
    openRef.current = null;
    setOpen(null);
    cur?.resolve(v);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!open) return;
    const found: Record<string, string> = {};
    for (const f of open.fields) {
      const msg = f.validate?.(values[f.name] ?? "") ?? null;
      if (msg) found[f.name] = msg;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const run = open.submit;
    if (!run) return finish(values);
    if (busy || held) return;
    const asked = open;
    const sent = values;
    setBusy(true);
    void run(sent).then(
      (outcome) => {
        // Remembered even when another question has replaced this one meanwhile.
        if (outcome === "unsure" || outcome === "absent") unsureRef.current.set(memoryKey(asked), { values: sent, read: outcome });
        else if (outcome === true) unsureRef.current.delete(memoryKey(asked));
        if (openRef.current !== asked) return;
        setBusy(false);
        if (outcome === false) return;
        finish(sent);
      },
      () => {
        if (openRef.current === asked) setBusy(false);
      },
    );
  };

  // Try again on a held question: reads whether the values sent landed. Shown done closes the dialog as a submit that
  // worked does; shown not done offers "again anyway"; a failed read keeps the hold and its line says so.
  const recheck = async () => {
    const asked = openRef.current;
    const back = asked ? unsureRef.current.get(memoryKey(asked)) : undefined;
    if (!asked?.recheck || !back) return;
    const landed = await asked.recheck(back.values);
    if (openRef.current !== asked || landed === null) return;
    if (landed) {
      unsureRef.current.delete(memoryKey(asked));
      return finish(back.values);
    }
    unsureRef.current.set(memoryKey(asked), { values: back.values, read: "absent" });
    setHold((h) => (h === "unsure" ? "absent" : h));
  };
  const label = open?.submitLabel ?? "OK";
  // Said only while the refilled values are unchanged: changed values are a new submit (sweep 2026-12-25).
  const memo = open && hold !== null ? unsureRef.current.get(memoryKey(open)) : undefined;

  const dialog = (
    // z-[110]: above every panel, sheet and banner in the app (the chat widget panel is z-[55], the update banner z-[80],
    // the screenshot editor z-[90]); a question opened behind the panel that asked it was invisible on a phone.
    <Modal open={open !== null} onClose={dismiss} title={open?.title ?? ""} size="sm" layerClass="z-[110]">
      {open && (
        <form onSubmit={submit} noValidate className="space-y-4">
          {open.description && <p className="text-sm text-secondary">{open.description}</p>}
          {memo && memo.read === "absent" ? (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              {absentFilled(label)}
            </p>
          ) : memo && open.recheck ? (
            <LoadFailedLine onRetry={recheck} className="text-xs text-amber-700 dark:text-amber-300">
              {unsureRecheck(label)}
            </LoadFailedLine>
          ) : memo ? (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              {UNSURE_FILLED}
            </p>
          ) : null}
          {open.fields.map((f) => {
            const id = `prompt-${f.name}`;
            const err = errors[f.name];
            return (
              <div key={f.name}>
                <label htmlFor={id} className="mb-1 block text-xs font-medium text-secondary">
                  {f.label}
                </label>
                <input
                  id={id}
                  name={f.name}
                  inputMode={f.inputMode ?? "text"}
                  value={values[f.name] ?? ""}
                  placeholder={f.placeholder}
                  onChange={(e) => {
                    setHold(null);
                    setValues((v) => ({ ...v, [f.name]: e.target.value }));
                  }}
                  aria-invalid={err ? true : undefined}
                  aria-describedby={err ? `${id}-err` : f.hint ? `${id}-hint` : undefined}
                  className="w-full rounded-lg border border-default bg-surface px-3 py-2 text-sm text-primary focus:border-strong focus:outline-none"
                />
                {f.hint && !err && (
                  <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
                    {f.hint}
                  </p>
                )}
                {err && (
                  <p id={`${id}-err`} role="alert" className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    {err}
                  </p>
                )}
              </div>
            );
          })}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={dismiss} disabled={busy} className="rounded-lg border border-default px-3 py-1.5 text-sm text-secondary hover:text-primary disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={busy || held} className="rounded-lg bg-ember-400 disabled:opacity-50 px-3 py-1.5 text-sm font-semibold text-[#09090B] hover:bg-ember-500">
              {hold === "absent" ? `${label} again anyway` : label}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );

  return [ask, dialog];
}

/**
 * A yes/no question in the same dialog, in place of window.confirm (2026-12-15). Resolves true only when the person
 * presses the confirm button; Cancel, Escape and the backdrop all answer false.
 *
 *   const [confirm, confirmDialog] = useConfirmDialog();
 *   if (!(await confirm({ title: "Retire this course?", description: "Reps who have it keep it.", confirmLabel: "Retire" }))) return;
 */
export function useConfirmDialog(): [
  (req: { title: string; description?: string; confirmLabel?: string }) => Promise<boolean>,
  React.ReactNode,
] {
  const [ask, dialog] = usePromptDialog();
  const confirm = useCallback(
    async (req: { title: string; description?: string; confirmLabel?: string }) =>
      (await ask({ title: req.title, description: req.description, submitLabel: req.confirmLabel ?? "Confirm", fields: [] })) !== null,
    [ask],
  );
  return [confirm, dialog];
}
