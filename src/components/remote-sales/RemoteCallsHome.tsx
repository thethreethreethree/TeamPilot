"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useRemoteMacroMode } from "@/lib/hooks/useRemoteMacroMode";
import { markTodaySeen, todaySeenToday } from "@/lib/coach/remote/todayShown";
import { StartSessionPanel } from "@/components/sales-coach/StartSessionPanel";
import { RemoteMacroToggle } from "@/components/remote-sales/RemoteMacroToggle";
import { GettingStarted } from "@/components/remote-sales/GettingStarted";
import { RemoteCallsList, type CallRow } from "@/components/remote-sales/RemoteCallsList";

/**
 * Remote Sales → Calls. The plan's "Done means" (docs/rss/docs/01-SCOPE.md): a rep uploads or live-records a phone or
 * video call, watches it go Uploading → Transcribing → Analysing → Scoring → Ready, and opens a session page with
 * talk-time lanes, stats, trackers and a scored rubric with evidence. So: start a call here, then every phone/video
 * call with its live stage chips. Rows open the session page, where the Remote call panel lives.
 *
 * Reads /api/coach/sales-session/list?context=remote (REMOTE_CONTEXTS, filtered in the query) — the same access rule
 * as everywhere: a rep sees their own calls, a manager their team.
 */
export function RemoteCallsHome() {
  const router = useRouter();
  const { enabled: macro } = useRemoteMacroMode();
  // General Sales Interface PDF: "a braindump when they first open the software". In Macro Mode the first visit of the
  // day goes to Today; after that, Calls opens as asked. Storage failing just means Calls shows (never a loop).
  useEffect(() => {
    if (macro !== true) return;
    if (todaySeenToday() !== false) return; // seen today, or storage unavailable (then Calls just shows)
    if (!markTodaySeen()) return;
    router.replace("/dashboard/remote-sales/today");
  }, [macro, router]);
  // The list's rows, for the at-a-glance tiles (RemoteCallsList reads them once and hands them up).
  const [rows, setRows] = useState<CallRow[] | null>(null);

  const weekAgo = Date.now() - 7 * 86_400_000;
  const thisWeek = (rows ?? []).filter((r) => Date.parse(r.startedAt) >= weekAgo).length;
  const withOutcome = (rows ?? []).filter((r) => r.outcome).length;

  return (
    <div className="space-y-6">
      <RemoteMacroToggle />
      {/* F36.40: first-week checklist; disappears when done or hidden. Not in Macro Mode (the PDF: "nothing else"). */}
      {macro !== true && <GettingStarted />}
      {macro !== true && <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Remote calls at a glance">
        {[
          { k: "Remote calls", v: rows ? rows.length : "—" },
          { k: "This week", v: rows ? thisWeek : "—" },
          { k: "With an outcome", v: rows ? withOutcome : "—" },
        ].map((t) => (
          <div key={t.k} className="rounded-xl border border-default bg-surface p-4">
            <p className="text-[11px] uppercase tracking-wider text-muted">{t.k}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-primary">{t.v}</p>
          </div>
        ))}
      </section>}

      <section aria-label="Start a remote call">
        <h2 className="mb-2 text-sm font-semibold text-primary">Start a call</h2>
        <p className="mb-3 text-xs text-secondary">
          Choose <b>Online video</b> or <b>Phone</b>. On the call&apos;s page, record it live or upload the recording; it is
          transcribed, analyzed and scored automatically.
        </p>
        <StartSessionPanel module="remote_sales" />
      </section>

      {/* Founder edits 2026-11-30 (E5): in Macro Mode the calls list is its own tab (Recordings); Calls is for calling. */}
      {macro !== true && <RemoteCallsList onRows={setRows} />}
    </div>
  );
}
