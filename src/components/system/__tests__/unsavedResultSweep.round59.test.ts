import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Cross-exam round 59: every screen that pays for an AI answer through usePaidRunHold either marks that answer while it
 * is on screen and saved nowhere (<UnsavedResult shown=…>, which holds the automatic update reload and the signed-out
 * redirect), or says in one line why a reload loses nothing ("// unsaved-result: none (…)"). A new paid screen with
 * neither fails here, so the question is asked of it before it ships.
 *
 * Cross-exam round 60: paid screens that run without usePaidRunHold were not asked. The sweep also finds a streamed
 * answer (useSseStream, sseRunAnswer) and a held run kept in the tab (keepRun or readHold from heldRunStore, and
 * useHeldRun, which keeps its run there too).
 */
const ROOTS = ["src/components", "src/app"];
const CALL = /\b(usePaidRunHold|useSseStream|sseRunAnswer|keepRun|readHold|useHeldRun)\(/;
const MARK = "<UnsavedResult shown=";
const NONE = "// unsaved-result: none (";

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__" && name !== "node_modules") sources(p, out);
    } else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}
const callers = ROOTS.flatMap((r) => sources(r)).filter((f) => CALL.test(readFileSync(f, "utf8")));

// Each mark, as written: flipping one to `false` (or loosening it) fails here even where no render test reaches it.
const MARKS: Record<string, string[]> = {
  "src/components/remote-sales/DealBrief.tsx": ["!!brief"],
  "src/components/remote-sales/DealEmailDraft.tsx": ["!!draft?.trim()"],
  "src/components/remote-sales/BriefTemplatePreview.tsx": ["!!answers && answers.length > 0"],
  "src/components/remote-sales/RemoteEngage.tsx": ["draft !== null && paidShown && (!draftKept || stepSignature(item.step) !== stepSig)", "aiDrafted && steps.length > 0", 'editing && !!start?.key.startsWith("draft-")'],
  "src/components/sessions/SessionDetailView.tsx": ["prep.hasContent", "prepAnswer.hasAnswer && !prepAnswer.failed"],
  "src/app/dashboard/sales-coach/training/page.tsx": ["!loading && !materialRun.holds.material && !refusal && !!material"],
  "src/app/dashboard/sales-coach/roleplay/page.tsx": ["!!practiceFocus && !!scenario && !assignment && !dealRun && !testRun"],
  "src/components/sales-coach/TrainingManager.tsx": ["draftShown"],
  "src/components/chats/SummarizeModal.tsx": ["ready"],
  "src/components/care/ConversationsApp.tsx": ["!!summary && !suppressed", "!!dissect?.hasSignal"],
  "src/components/care/mobile/CareRadialHome.tsx": ["!!sheet && !sheet.loading && !sheet.error && !sheetHold && !sheet.suppressed && !sheet.fallback && !!sheet.result?.trim()"],
  "src/components/tasks/TaskRefinementPanel.tsx": ["!!draft"],
  "src/app/dashboard/page.tsx": ["!!questions && !loadingBriefing"],
  "src/app/dashboard/dissect/page.tsx": ['!!dissect && ((dissect.hasSignal && !savedId) || thread.some((t) => t.role === "coach"))'],
  "src/app/dashboard/schedule/timeoff/page.tsx": ["!!evaluation?.proposal"], // cross-exam round 60: only a proposal is paid
  "src/app/dashboard/schedule/import/page.tsx": ['!done && mode === "csv" && !!prop && propPaid'],
  "src/app/dashboard/diagnose/page.tsx": ["!!ripples && ripples.length > 0 && run.chosen?.predictedRipples !== ripples"],
  // Cross-exam round 60: found by the widened sweep.
  "src/components/chats/FormulateResponseModal.tsx": ["composedReady"],
  "src/components/chats/GuideMyResponseModal.tsx": ["ready"],
  "src/components/sales-coach/PivotAndScores.tsx": ["!result.stored"],
  "src/components/sales-coach/TeamTrainingBriefPanel.tsx": ["briefUnsaved && !!brief?.ok"],
  "src/components/remote-sales/AskCalls.tsx": ["!!answer && answerUnsaved"],
  // Review round 61: an Ask answer whose best-effort save failed (saved: false, or no chat named).
  "src/components/sales-coach/SessionCoachTools.tsx": ["turns.some((t) => t.unsaved)"],
};
// Screens whose paid answer survives a reload, or is shown by a component that marks it.
const NONE_FILES = [
  "src/components/sales-coach/CourseManager.tsx",
  "src/app/dashboard/decisions/page.tsx",
  "src/app/dashboard/brain/page.tsx",
  "src/app/dashboard/chats/[id]/page.tsx",
  // Cross-exam round 60: found by the widened sweep; each keeps its answer on the server and reads it back.
  "src/components/sales-coach/RemoteCallPanel.tsx",
  "src/components/sales-coach/FollowThroughPanel.tsx",
  "src/components/sales-coach/PitchScorePanel.tsx",
  "src/components/sales-coach/SessionTranscript.tsx",
  "src/components/remote-sales/CustomBriefs.tsx",
  "src/components/remote-sales/MeetingDebrief.tsx",
  "src/components/remote-sales/ObjectionTracker.tsx",
  "src/components/remote-sales/TopicSections.tsx",
  "src/components/remote-sales/MacroCallView.tsx",
  "src/components/remote-sales/DealPlaybook.tsx",
  "src/components/remote-sales/DealAiFields.tsx",
  "src/components/chats/InThreadDecisionDialogue.tsx",
  "src/app/dashboard/sales-coach/[id]/after-pitch/page.tsx",
  "src/app/dashboard/sales-coach/sessions/page.tsx",
];

describe("paid AI answers that a reload would lose are marked (cross-exam rounds 59 and 60)", () => {
  it("finds the paid screens (the sweep is not reading an empty tree)", () => {
    expect(callers.length).toBeGreaterThanOrEqual(45);
    for (const f of [...Object.keys(MARKS), ...NONE_FILES]) expect(callers, f).toContain(f);
  });

  it("every file that calls usePaidRunHold marks its answer or says why a reload loses nothing", () => {
    const bare = callers.filter((f) => {
      const src = readFileSync(f, "utf8");
      return !src.includes(MARK) && !src.includes(NONE);
    });
    expect(bare).toEqual([]);
  });

  it("a 'none' line sits on the paid call it explains and gives a reason", () => {
    for (const f of callers) {
      const lines = readFileSync(f, "utf8").split("\n");
      lines.forEach((l, i) => {
        if (!l.includes(NONE)) return;
        expect(l, f).toMatch(/\/\/ unsaved-result: none \(.{10,}\)\s*$/);
        expect(lines.slice(i + 1, i + 4).some((n) => CALL.test(n)), `${f}:${i + 1}`).toBe(true);
      });
    }
    for (const f of NONE_FILES) expect(readFileSync(f, "utf8"), f).toContain(NONE);
  });

  it("each round 59 mark is in place, exactly as written, and nowhere a constant", () => {
    for (const [f, conds] of Object.entries(MARKS)) {
      const src = readFileSync(f, "utf8");
      expect(src, f).toContain('import { UnsavedResult } from "@/components/system/UnsavedResult";');
      for (const c of conds) expect(src.split(`${MARK}{${c}} />`).length - 1, `${f}: ${c}`).toBe(1);
      expect(src.split(MARK).length - 1, f).toBe(conds.length);
    }
    for (const f of callers) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/<UnsavedResult shown=\{(true|false)\}/);
      expect(src, f).not.toMatch(/<UnsavedResult shown \/>/);
    }
  });
});
