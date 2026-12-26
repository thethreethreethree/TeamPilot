"use client";

import { useEffect, useRef, useState } from "react";
import type { Template } from "./EngageTemplates";
import { collateralLine } from "@/lib/coach/remote/engage/collateral";
import { sendJson } from "@/lib/http/fetchJson";

/**
 * C-ENAB-43 (0596): on an email step in Engage Today, add a piece of collateral (a deck or one-pager from the Templates
 * library) to the end of the email as "name: link", for the rep to reword. Nothing is sent; nothing shows when the
 * library has no collateral.
 *
 * C-DEAL-69 (0603, 2026-12-26): with a deal, the company's collateral is added as a tracked link (elostate.com/l/…) whose
 * opens the deal shows. A press with no answer is sent once more with the same key, which finds the link the first one
 * made rather than making a second. If that one gets no answer either, nothing is added, and the next pick of the same
 * collateral uses the same key, so a link the server did make is found, never made twice (review round 52). If no
 * tracked link can be made, the plain link is added and the line says opens of it are not counted. A rep's personal
 * collateral is always added as its plain link.
 */
export const TRACKED = "Added as a tracked link: the deal shows when it is opened.";
export const PERSONAL = "Added as its own link: opens are counted only for the company's collateral.";
export const UNTRACKED = "Added as its own link: a tracked link couldn't be made just now, so opens of this one are not counted.";
// The route's 503 before 0603 is applied (review round 51): "just now" would say a retry helps, and it won't.
export const NOT_SET_UP = "Added as its own link: open tracking isn't set up on this account yet, so opens of this one are not counted.";
export const NO_ANSWER = "Nothing was added: the server did not answer. Pick it again; if it made the link, the same link is added.";

type Note = { text: string; alert: boolean };

export function EngageCollateralPick({ templates, onAdd, className, prospectId }: { templates: Template[]; onAdd: (line: string) => void; className?: string; prospectId?: string }) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  /** A press's key kept per collateral after no answer, so picking it again finds that press's link (review round 52). */
  const pending = useRef(new Map<string, string>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const list = templates.filter((t) => t.kind === "collateral" && collateralLine(t));
  if (list.length === 0) return null;

  const pick = async (t: Template) => {
    const plain = collateralLine(t);
    if (!plain) return;
    if (!prospectId || !t.isCompany) {
      onAdd(plain);
      setNote(prospectId ? { text: PERSONAL, alert: false } : null);
      return;
    }
    setAdding(true);
    setNote(null);
    const key = pending.current.get(t.id) ?? crypto.randomUUID();
    const send = () => sendJson(`/api/coach/remote/prospects/${prospectId}/collateral-links`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId: t.id, key }) });
    let r = await send();
    // No answer: the same key again finds the link the first press made, if it made one.
    if (r.unknown) r = await send();
    if (r.unknown) pending.current.set(t.id, key);
    else pending.current.delete(t.id);
    if (!live.current) return;
    setAdding(false);
    if (r.unknown) {
      setNote({ text: NO_ANSWER, alert: true });
      return;
    }
    if (r.ok && typeof r.j?.url === "string") {
      // The name the link was made with, which is the name its page shows (cross-exam round 52); the list's if none.
      const named = typeof r.j.name === "string" && r.j.name.trim() ? r.j.name.trim() : t.name.trim();
      onAdd(`${named}: ${r.j.url}`);
      setNote({ text: TRACKED, alert: false });
      return;
    }
    if (r.j?.gone) {
      // The library item changed or was removed since the list was read: nothing is added, so no stale link goes out.
      setNote({ text: typeof r.j.error === "string" ? r.j.error : "That collateral changed just now. Pick it again.", alert: true });
      return;
    }
    onAdd(plain);
    setNote(r.j?.personal ? { text: PERSONAL, alert: false } : r.status === 503 && r.j?.untracked ? { text: NOT_SET_UP, alert: true } : { text: UNTRACKED, alert: true });
  };

  return (
    <>
      <select
        value=""
        disabled={adding}
        onChange={(e) => {
          const t = list.find((x) => x.id === e.currentTarget.value);
          if (t) void pick(t);
        }}
        aria-label="Add collateral"
        className={className}
      >
        <option value="">{adding ? "Adding…" : "Add collateral…"}</option>
        {list.map((t) => (
          <option key={t.id} value={t.id} title={t.body}>
            {t.name}
          </option>
        ))}
      </select>
      {note && (
        <span role={note.alert ? "alert" : "status"} className={`w-full text-[11px] ${note.alert ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>
          {note.text}
        </span>
      )}
    </>
  );
}
