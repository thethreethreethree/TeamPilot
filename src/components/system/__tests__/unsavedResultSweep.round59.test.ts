import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Cross-exam round 59: every screen that pays for an AI answer through usePaidRunHold either marks that answer while it
 * is on screen and saved nowhere (<UnsavedResult shown=…>, which holds the automatic update reload and the signed-out
 * redirect), or says in one line why a reload loses nothing ("// unsaved-result: none (…)"). A new paid screen with
 * neither fails here, so the question is asked of it before it ships.
 */
const ROOTS = ["src/components", "src/app"];
const CALL = /\busePaidRunHold\(/;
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
  "src/components/remote-sales/RemoteEngage.tsx": ["draft !== null && paidShown", "aiDrafted && steps.length > 0", 'editing && !!start?.key.startsWith("draft-")'],
  "src/components/sessions/SessionDetailView.tsx": ["prep.hasContent", "prepAnswer.hasAnswer && !prepAnswer.failed"],
  "src/app/dashboard/sales-coach/training/page.tsx": ["open && !loading && !materialRun.holds.material && !refusal && !!material"],
  "src/app/dashboard/sales-coach/roleplay/page.tsx": ["!!practiceFocus && !!scenario && !assignment && !dealRun && !testRun"],
  "src/components/sales-coach/TrainingManager.tsx": ["draftShown"],
  "src/components/chats/SummarizeModal.tsx": ["ready"],
  "src/components/care/ConversationsApp.tsx": ["!!summary && !suppressed", "!!dissect?.hasSignal"],
  "src/components/care/mobile/CareRadialHome.tsx": ["!!sheet && !sheet.loading && !sheet.error && !sheetHold && !!sheet.result?.trim()"],
  "src/components/tasks/TaskRefinementPanel.tsx": ["!!draft"],
  "src/app/dashboard/page.tsx": ["!!questions && !loadingBriefing"],
  "src/app/dashboard/dissect/page.tsx": ['!!dissect && ((dissect.hasSignal && !savedId) || thread.some((t) => t.role === "coach"))'],
  "src/app/dashboard/schedule/timeoff/page.tsx": ["!!v"],
  "src/app/dashboard/schedule/import/page.tsx": ['!done && mode === "csv" && !!prop && propPaid'],
  "src/app/dashboard/diagnose/page.tsx": ["!!ripples && ripples.length > 0 && run.chosen?.predictedRipples !== ripples"],
};
// Screens whose paid answer survives a reload, or is shown by a component that marks it.
const NONE_FILES = [
  "src/components/sales-coach/CourseManager.tsx",
  "src/app/dashboard/decisions/page.tsx",
  "src/app/dashboard/brain/page.tsx",
  "src/app/dashboard/chats/[id]/page.tsx",
];

describe("paid AI answers that a reload would lose are marked (cross-exam round 59)", () => {
  it("finds the paid screens (the sweep is not reading an empty tree)", () => {
    expect(callers.length).toBeGreaterThanOrEqual(25);
    for (const f of [...Object.keys(MARKS), ...NONE_FILES]) expect(callers, f).toContain(f);
  });

  it("every file that calls usePaidRunHold marks its answer or says why a reload loses nothing", () => {
    const bare = callers.filter((f) => {
      const src = readFileSync(f, "utf8");
      return !src.includes(MARK) && !src.includes(NONE);
    });
    expect(bare).toEqual([]);
  });

  it("a 'none' line sits on the usePaidRunHold call it explains and gives a reason", () => {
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
