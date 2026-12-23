"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { CoachAssessmentBoard } from "@/components/sales-coach/CoachAssessmentBoard";
import { UnscoredBacklog } from "@/components/sales-coach/UnscoredBacklog";
import { DisputeQueue } from "@/components/sales-coach/DisputeQueue";
import { ScoringRubricSheet } from "@/components/sales-coach/ScoringRubricSheet";
import { rubricForChannel } from "@/lib/coach/pitchScore/rubricRegistry";

/**
 * Remote Sales → Team: the manager's own page (Moses's revisions, 2026-12-23: "Manager will have a different page where it
 * looks exactly like the D2D one"). Laid out as the door-to-door Coach Assessment page is: the Scoring rubric button, the
 * unscored backlog (it explains an empty board, so it comes first), the dispute queue (someone is already waiting on a
 * reply), then the board, over phone and video calls, with the door figures collapsed rather than removed
 * (supervisor 2026-12-24: the first version had only the board). The backlog and the queue are the same live parts as
 * on Coaching, which keeps them. Only a manager or admin has the tab; anyone else who opens the address gets the
 * board's own "this page compares reps" notice (the route answers 403), and the backlog renders nothing for them.
 */
export default function RemoteSalesTeamPage() {
  const [rubricOpen, setRubricOpen] = useState(false);
  // Bumped when "Score them all" finishes, so the board re-reads instead of showing the old empty state.
  const [boardKey, setBoardKey] = useState(0);
  // The rubric phone and video calls are scored under today (the door rubric until D6 is approved).
  const rubricVersion = rubricForChannel("phone").version;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setRubricOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-default bg-surface px-3 py-1.5 text-[11px] text-secondary hover:text-primary hover:border-strong transition-colors"
        >
          <Info className="w-3.5 h-3.5 text-brand" aria-hidden />
          Scoring rubric
        </button>
      </div>
      {rubricOpen && <ScoringRubricSheet version={rubricVersion} onClose={() => setRubricOpen(false)} />}
      <UnscoredBacklog module="remote_sales" onDone={() => setBoardKey((k) => k + 1)} />
      <DisputeQueue module="remote_sales" />
      <CoachAssessmentBoard key={boardKey} module="remote_sales" />
    </div>
  );
}
