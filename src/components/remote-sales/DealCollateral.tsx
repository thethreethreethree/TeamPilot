"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { opensLine, type SentCollateral } from "@/lib/coach/remote/engage/collateralLinks";

/**
 * Collateral added to emails (0603; Gong gap C-DEAL-69, 2026-12-26): on a deal, each piece of company collateral added
 * to an email as a tracked link — who added it, when, and how often it was opened. Shows nothing until a tracked link
 * exists. EloState sends nothing (the email goes out through the rep's own mail), so the title says added, not sent
 * (review round 51). An open is counted when someone presses Continue on the link's page, whoever they are: the buyer,
 * someone they forwarded it to, a teammate testing it. The panel says so, so a count is not read as proof the buyer
 * read it.
 */
type Data = { available: boolean; links: SentCollateral[] };
export const OPENS_NOTE = "Added to an email here does not mean the email was sent. An open counts each time someone pressed Continue on the link's page: the buyer, or someone they forwarded it to. A press by anyone signed in to your company is not counted.";

const day = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export function DealCollateral({ dealId }: { dealId: string }) {
  const url = `/api/coach/remote/prospects/${dealId}/collateral-links`;
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Partial<Data>;
      setData({ available: j.available !== false, links: Array.isArray(j.links) ? j.links : [] });
      setFailed(false);
    } catch {
      setFailed(true);
      throw new Error("load");
    }
  }, [url]);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  if (failed && !data) return <LoadFailedLine onRetry={load}>Couldn&apos;t load the collateral added to emails on this deal.</LoadFailedLine>;
  if (!data || !data.available || data.links.length === 0) return null;
  return (
    <section aria-label="Collateral added to emails" className="space-y-1 rounded-lg border border-default p-2 text-xs">
      <p className="flex items-center gap-1 font-semibold text-primary"><FileText className="h-3.5 w-3.5" aria-hidden /> Collateral added to emails</p>
      <ul className="space-y-1">
        {data.links.map((l) => (
          <li key={l.id} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-primary">{l.name}</span>
            <span className="text-muted">added by {l.by} {day(l.addedAt)}</span>
            <span className={l.opens > 0 ? "text-secondary" : "text-muted"}>
              {opensLine(l)}
              {l.lastOpen ? `, last ${day(l.lastOpen)}` : ""}
            </span>
          </li>
        ))}
      </ul>
      {failed && <LoadFailedLine onRetry={load}>Couldn&apos;t read the collateral again; what was shown before is still here.</LoadFailedLine>}
      <p className="text-[11px] text-muted">{OPENS_NOTE}</p>
    </section>
  );
}
