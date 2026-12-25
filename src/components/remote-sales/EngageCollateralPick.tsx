"use client";

import type { Template } from "./EngageTemplates";
import { collateralLine } from "@/lib/coach/remote/engage/collateral";

/**
 * C-ENAB-43 (0596): on an email step in Engage Today, add a piece of collateral (a deck or one-pager from the Templates
 * library) to the end of the email as "name: link", for the rep to reword. Nothing is sent; nothing shows when the
 * library has no collateral.
 */
export function EngageCollateralPick({ templates, onAdd, className }: { templates: Template[]; onAdd: (line: string) => void; className?: string }) {
  const list = templates.filter((t) => t.kind === "collateral" && collateralLine(t));
  if (list.length === 0) return null;
  return (
    <select
      value=""
      onChange={(e) => {
        const t = list.find((x) => x.id === e.currentTarget.value);
        const line = t ? collateralLine(t) : null;
        if (line) onAdd(line);
      }}
      aria-label="Add collateral"
      className={className}
    >
      <option value="">Add collateral…</option>
      {list.map((t) => (
        <option key={t.id} value={t.id} title={t.body}>
          {t.name}
        </option>
      ))}
    </select>
  );
}
