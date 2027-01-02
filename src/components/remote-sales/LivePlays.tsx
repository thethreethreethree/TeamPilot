"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import LoadFailedLine from "@/components/ui/LoadFailedLine";
import { liveMessagesSaid, type LiveMessage, type LiveTurn } from "@/lib/coach/remote/salesPlays";

/**
 * The plays on today for this rep, on their live call screen (gap C-AI-48 "real-time seller guidance", 2027-01-02).
 * Each message ticks itself when the rep says it (the same whole-word matcher as the call's report). A smart message
 * can't be heard live, so it stays a reminder. The ticks are a guide: the play's report counts what was said once the
 * call is analyzed. Nothing here is saved, and no play means nothing is shown.
 */
type LivePlay = { id: string; name: string; why: string | null; messages: LiveMessage[] };

export function LivePlays({ turns }: { turns: LiveTurn[] }) {
  const [plays, setPlays] = useState<LivePlay[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/coach/remote/plays?live=1");
      // Signed out or sales plays not switched on: no guide, and nothing to say about it on a live call.
      if (r.status === 401 || r.status === 404) return setPlays([]);
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { available?: boolean; plays?: LivePlay[] };
      setPlays(j.available === false ? [] : (j.plays ?? []).filter((p) => p.messages.length > 0));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const all = useMemo(() => (plays ?? []).flatMap((p) => p.messages), [plays]);
  const said = useMemo(() => liveMessagesSaid(all, turns), [all, turns]);

  if (failed && !plays)
    return (
      <LoadFailedLine onRetry={load} className="mt-3 text-xs text-amber-700 dark:text-amber-300">
        Your sales plays couldn&apos;t be loaded.
      </LoadFailedLine>
    );
  if (!plays || plays.length === 0) return null;

  return (
    <section className="mt-3 rounded-lg border border-default bg-surface-raised p-2.5" aria-label="Sales plays for this call">
      {plays.map((p) => {
        // Only a keyword message can tick live, so the count is of those (supervisor round 74): a smart message would
        // keep "2 of 3" on screen for a rep who said everything that can be heard.
        const tickable = p.messages.filter((m) => m.kind !== "smart");
        const done = tickable.filter((m) => said.has(m.id)).length;
        return (
          <div key={p.id} className="mb-2 last:mb-0">
            <p className="text-xs font-semibold text-primary">
              Play: {p.name}{" "}
              <span className="font-normal text-muted">
                {tickable.length > 0 && `· ${done} of ${tickable.length} said`}
                {tickable.length < p.messages.length && ` · ${p.messages.length - tickable.length} counted after the call`}
              </span>
            </p>
            {p.why && <p className="text-[11px] text-secondary">{p.why}</p>}
            <ul className="mt-1 space-y-0.5">
              {p.messages.map((m) => {
                const yes = said.has(m.id);
                return (
                  <li key={m.id} className="flex items-center gap-1.5 text-xs">
                    {yes ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden /> : <Circle className="h-3.5 w-3.5 text-muted" aria-hidden />}
                    <span className={yes ? "text-secondary" : "text-primary"}>{m.name}</span>
                    <span className="sr-only">{yes ? "said" : m.kind === "smart" ? "not heard live; counted after the call" : "not said yet"}</span>
                    {m.kind === "smart" && <span className="text-[10px] text-muted">(counted after the call)</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      <p className="text-[10px] text-muted">Ticks are a guide. The play&apos;s report counts what was said once the call is analyzed.</p>
    </section>
  );
}
