"use client";

import { useCallback, useRef, useState } from "react";
import Modal from "./Modal";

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
  description?: string;
  fields: PromptField[];
  submitLabel?: string;
};

type Open = PromptRequest & { resolve: (v: Record<string, string> | null) => void };

export function usePromptDialog(): [(req: PromptRequest) => Promise<Record<string, string> | null>, React.ReactNode] {
  const [open, setOpen] = useState<Open | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const openRef = useRef<Open | null>(null);

  const ask = useCallback(
    (req: PromptRequest) =>
      new Promise<Record<string, string> | null>((resolve) => {
        // A second ask while one is open answers the first as cancelled, so no caller waits forever.
        openRef.current?.resolve(null);
        const next = { ...req, resolve };
        openRef.current = next;
        setValues(Object.fromEntries(req.fields.map((f) => [f.name, f.defaultValue ?? ""])));
        setErrors({});
        setOpen(next);
      }),
    [],
  );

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
    if (Object.keys(found).length === 0) finish(values);
  };

  const dialog = (
    // z-[110]: above every panel, sheet and banner in the app (the chat widget panel is z-[55], the update banner z-[80],
    // the screenshot editor z-[90]); a question opened behind the panel that asked it was invisible on a phone.
    <Modal open={open !== null} onClose={() => finish(null)} title={open?.title ?? ""} size="sm" layerClass="z-[110]">
      {open && (
        <form onSubmit={submit} noValidate className="space-y-4">
          {open.description && <p className="text-sm text-secondary">{open.description}</p>}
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
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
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
            <button type="button" onClick={() => finish(null)} className="rounded-lg border border-default px-3 py-1.5 text-sm text-secondary hover:text-primary">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-ember-400 px-3 py-1.5 text-sm font-semibold text-[#09090B] hover:bg-ember-500">
              {open.submitLabel ?? "OK"}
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
