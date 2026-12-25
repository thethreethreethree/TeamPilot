import { describe, it, expect } from "vitest";
import { briefSteps, measureAgent, type MeasureRun } from "../agentMeasure";

/** C-PLAT-07: what followed an agent's runs, counted from the record. */
const run = (id: number, o: Partial<MeasureRun> = {}): MeasureRun => ({ id, prospect_id: "d1", test: false, ok: true, skipped: null, results: [], approves_run: null, ...o });

describe("measureAgent", () => {
  it("counts runs, actions, approvals; tests and conditions-not-met are not acted runs", () => {
    const m = measureAgent({
      runs: [
        run(1, { results: [{ kind: "todo", ok: true, ref: "t1" }, { kind: "webhook", ok: false }] }),
        run(2, { test: true, results: [{ kind: "todo", ok: true, ref: "tx" }] }),
        run(3, { skipped: "Already done by another run." }),
        run(4, { skipped: "Waiting for approval", results: [{ kind: "brief", ok: true }, { kind: "notify", ok: true }] }),
        run(5, { skipped: "Waiting for approval", results: [{ kind: "notify", ok: true }] }),
        run(6, { skipped: "Waiting for approval", results: [{ kind: "notify", ok: true }] }),
        run(7, { approves_run: 4, prospect_id: "d2", results: [{ kind: "brief", ok: true, detail: "Wrote the deal brief.", ref: "b1" }] }),
      ],
      decisions: [{ run_id: 4, decision: "approve" }, { run_id: 5, decision: "decline" }],
      taskStatus: new Map([["t1", "Completed"], ["tx", "Cancelled"]]),
      briefs: new Map([["b1", { steps: 3, latest: new Map([[0, "added"], [1, "declined"]]) }]]),
      dealStatus: new Map([["d1", "won"]]),
    });
    expect(m.runs).toEqual({ total: 6, acted: 2, skipped: 1, waiting: 1, tests: 1 });
    expect(m.actions).toEqual({ done: 2, notDone: 1, waiting: 1 });
    expect(m.approvals).toEqual({ approved: 1, declined: 1, undecided: 1 });
    // The test run's to-do is not counted.
    expect(m.todos).toEqual({ added: 1, completed: 1, notDoing: 0, open: 0, notVisible: 0, untracked: 0 });
    expect(m.steps).toEqual({ briefs: 1, suggested: 3, added: 1, notDoing: 1, undecided: 1, briefsNotVisible: 0, briefsUntracked: 0 });
    // d2 can't be opened by the reader: counted as not visible, never guessed.
    expect(m.deals).toEqual({ actedOn: 2, won: 1, lost: 0, open: 0, notVisible: 1 });
  });

  it("a lost deal is counted as lost, an open one as open, each deal once however many runs acted on it", () => {
    const m = measureAgent({
      runs: [run(1, { prospect_id: "d1", results: [{ kind: "notify", ok: true }] }), run(2, { prospect_id: "d1", results: [{ kind: "notify", ok: true }] }), run(3, { prospect_id: "d2", results: [{ kind: "notify", ok: true }] })],
      decisions: [], taskStatus: new Map(), briefs: new Map(),
      dealStatus: new Map([["d1", "lost"], ["d2", "open"]]),
    });
    expect(m.deals).toEqual({ actedOn: 2, won: 0, lost: 1, open: 1, notVisible: 0 });
  });

  it("to-dos and briefs without a ref are counted as not tracked; a to-do the reader can't see is not visible", () => {
    const m = measureAgent({
      runs: [run(1, { results: [
        { kind: "todo", ok: true, detail: "Added the to-do “x”." },
        { kind: "todo", ok: true, ref: "t9" },
        { kind: "todo", ok: true, ref: "t8" },
        { kind: "brief", ok: true, detail: "Wrote the deal brief." },
        { kind: "brief", ok: true, detail: "No call transcripts yet; nothing to brief." },
      ] })],
      decisions: [],
      taskStatus: new Map([["t8", "In Progress"]]),
      briefs: new Map(),
      dealStatus: new Map([["d1", "open"]]),
    });
    expect(m.todos).toEqual({ added: 2, completed: 0, notDoing: 0, open: 1, notVisible: 1, untracked: 1 });
    expect(m.steps.briefsUntracked).toBe(1);
    expect(m.steps.briefs).toBe(0);
    expect(m.deals).toEqual({ actedOn: 1, won: 0, lost: 0, open: 1, notVisible: 0 });
  });

  it("a brief's steps follow dealSteps' rule: a reopened decline is undecided again", () => {
    const b = briefSteps([{ id: 7, brief: { next: [{ text: "a" }, { text: "b" }] } }], [
      { id: 1, brief_id: 7, step: 0, decision: "declined" },
      { id: 2, brief_id: 7, step: 0, decision: "reopened" },
      { id: 3, brief_id: 7, step: 1, decision: "added", task_id: "t" },
    ]);
    expect(b.get("7")!.steps).toBe(2);
    expect(b.get("7")!.latest.get(0)).toBe("open");
    expect(b.get("7")!.latest.get(1)).toBe("added");
  });
});
