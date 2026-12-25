"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";

/**
 * Engage → Analytics: email templates by result (0553; Gong gap C-ENG-05). Per template: emails sent from it, the
 * people they went to, and how many of those replied after it with no other email in between (the rule is in
 * flows.ts templateStats). Loading, a failed read and "not switched on yet" are each said, never shown as an empty table.
 */
type Row = { templateId: string; name: string | null; removed: boolean; sent: number; people: number; replied: number };
type Answer = { available: boolean; days: number; templates: Row[] };

export function EngageTemplateResults({ days }: { days: 30 | 90 }) {
  const [data, setData] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again runs the read again (2026-12-24 sweep: this line said only to refresh the page).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    fetch(`/api/coach/remote/engage/stats/templates?days=${days}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Answer;
        if (live) setData(j);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [days, attempt]);

  return (
    <section aria-label="Templates by result" className="space-y-1.5">
      <h3 className="text-xs font-semibold text-primary">Templates</h3>
      {failed ? (
        <LoadFailedLine onRetry={() => setAttempt((n) => n + 1)} className="text-xs text-secondary">Couldn&apos;t load the template results.</LoadFailedLine>
      ) : !data ? (
        <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading templates…</p>
      ) : !data.available ? (
        <p className="text-xs text-secondary">Template results start once this update is switched on for your company.</p>
      ) : data.templates.length === 0 ? (
        <p className="text-xs text-secondary">No email step was marked done from a template in the last {days} days. Pick a template on an email step, then mark it done, and it shows here.</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-default bg-surface">
            <table className="w-full min-w-[32rem] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Template</th>
                  <th className="px-3 py-2 text-right font-medium">Emails</th>
                  <th className="px-3 py-2 text-right font-medium">People</th>
                  <th className="px-3 py-2 text-right font-medium">Replied</th>
                  <th className="px-3 py-2 text-right font-medium" title="People who replied after it ÷ people it was sent to">Reply rate</th>
                </tr>
              </thead>
              <tbody>
                {data.templates.map((t) => (
                  <tr key={t.templateId} className="border-t border-default">
                    <td className="px-3 py-2 text-primary">
                      {t.name ?? "A template you can't see"}
                      {t.removed && <span className="ml-1 text-[10px] text-muted">(removed)</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-secondary">{t.sent}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-secondary">{t.people}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-secondary">{t.replied}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-primary">{t.people ? `${Math.round((t.replied / t.people) * 100)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted">Emails sent from a template and replies in the last {days} days. A reply counts for the last email before it; one written without a template counts for none. Opens and clicks aren&apos;t counted, because the email goes from your own mail.</p>
        </>
      )}
    </section>
  );
}
