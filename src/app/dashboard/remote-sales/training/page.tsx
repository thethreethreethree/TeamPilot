"use client";

import { TrainingManager } from "@/components/sales-coach/TrainingManager";
import { CoachingPlans } from "@/components/sales-coach/CoachingPlans";
import { TrainingImpact } from "@/components/sales-coach/TrainingImpact";
import { AssignedPractice } from "@/components/sales-coach/AssignedPractice";
import { AssignedCourses } from "@/components/sales-coach/AssignedCourses";
import { CourseManager } from "@/components/sales-coach/CourseManager";
import { ElementResourceManager } from "@/components/sales-coach/ElementResources";
import { useIsSalesCoachManager } from "@/lib/hooks/useCurrentUserRole";
import { ObjectionTracker } from "@/components/remote-sales/ObjectionTracker";
import { Collapsible } from "@/components/ui/Collapsible";

/**
 * Remote Sales → Training (plan Phase 7): managers turn a call into a scenario and assign it with a due date; reps
 * see "Assigned to you" and practise in the role-play screen. Placement only — D18 (Bootcamp or a Training tab) kept
 * the screen unplaced; the founder asked for the module to show every built part (2026-11-22), and moving it is one
 * import. Bootcamp is unchanged. Courses (2026-11-26, F17.1, 0355): reps see "Your courses" first; managers write and
 * assign them above the practice scenarios.
 */
export default function RemoteSalesTrainingPage() {
  const isManager = useIsSalesCoachManager();
  // Coaching mode edits PDF (2026-12-20), Role-play "lets have it simple · take reds out": the role-play stays in view
  // (what's assigned to practise, and a manager's scenarios); coaching plans, objections, courses and course progress
  // are crossed out, so they — with the impact and scorecard links below them — sit in one closed row. None deleted.
  return (
    <div className="space-y-6">
      <AssignedPractice />
      {isManager && <TrainingManager />}
      <Collapsible label="Coaching plans, objections and courses">
        {/* C-ENAB-40 (0509): a rep sees their open coaching plans first; a manager writes and follows their team's. */}
        <CoachingPlans manager={isManager} />
        <AssignedCourses />
        {/* RSS Phase 18: the objections that trip you up (also on Training → Objections). */}
        <ObjectionTracker />
        {isManager && <CourseManager />}
        {/* C-ENAB-38: each scenario's completers, their win rate before vs after — beside, never proof of, cause. */}
        {isManager && <TrainingImpact />}
        {/* RSS Phase 14b (0416; Gong F15.16): links on scorecard elements, shown on calls that miss them. */}
        {isManager && <ElementResourceManager />}
      </Collapsible>
    </div>
  );
}
