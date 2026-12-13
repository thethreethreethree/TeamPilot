import { describe, it, expect } from "vitest";
import { categoryValueAt, createdByWeek, openValueAt, pipelineChanges, stageFunnel, summarize, type ProspectEvent } from "../pipelineChanges";

let n = 0;
const ev = (prospectId: string, at: string, kind: string, value: Record<string, unknown>): ProspectEvent => ({ prospectId, kind, value, at, id: ++n });
const FROM = "2026-11-16T00:00:00Z";
const TO = "2026-11-23T00:00:00Z";

describe("pipelineChanges", () => {
  it("a deal created in the week is new (its creation events are not changes); later events are", () => {
    const c = pipelineChanges([
      ev("a", "2026-11-17T10:00:00Z", "name", { text: "Acme" }),
      ev("a", "2026-11-17T10:00:01Z", "stage", { status: "open", label: "Discovery" }),
      ev("a", "2026-11-17T10:00:01Z", "amount", { amount: 900 }),
      ev("a", "2026-11-19T10:00:00Z", "stage", { status: "open", label: "Demo" }),
    ], FROM, TO);
    expect(c.map((x) => x.kind).sort()).toEqual(["new", "stage"]);
    expect(c.find((x) => x.kind === "new")).toMatchObject({ amount: 900 });
    expect(c.find((x) => x.kind === "stage")).toMatchObject({ from: "Discovery", to: "Demo" });
  });
  it("won and lost carry the amount at the time; amount and close-date moves are classified; events outside the week are ignored", () => {
    const c = pipelineChanges([
      ev("b", "2026-11-01T10:00:00Z", "stage", { status: "open" }),
      ev("b", "2026-11-01T10:00:00Z", "amount", { amount: 500 }),
      ev("b", "2026-11-01T10:00:00Z", "close_date", { date: "2026-11-30" }),
      ev("b", "2026-11-10T10:00:00Z", "amount", { amount: 600 }), // before the week
      ev("b", "2026-11-18T10:00:00Z", "close_date", { date: "2026-12-15" }),
      ev("b", "2026-11-19T10:00:00Z", "amount", { amount: 800 }),
      ev("b", "2026-11-20T10:00:00Z", "stage", { status: "won" }),
      ev("c", "2026-11-01T10:00:00Z", "stage", { status: "open" }),
      ev("c", "2026-11-01T10:00:00Z", "close_date", { date: "2026-12-20" }),
      ev("c", "2026-11-21T10:00:00Z", "close_date", { date: "2026-12-01" }),
      ev("c", "2026-11-22T10:00:00Z", "stage", { status: "lost" }),
    ], FROM, TO);
    expect(c.map((x) => [x.prospectId, x.kind])).toEqual([
      ["c", "lost"], ["c", "close_pulled_in"], ["b", "won"], ["b", "amount"], ["b", "close_slipped"],
    ]);
    expect(c.find((x) => x.kind === "won")).toMatchObject({ amount: 800 });
    expect(c.find((x) => x.kind === "amount")).toMatchObject({ from: 600, to: 800 });
    expect(summarize(c)).toMatchObject({ won: 1, wonValue: 800, lost: 1, slipped: 1, new: 0 });
  });
});

describe("openValueAt and stageFunnel", () => {
  it("open value as of each instant: created before, still open then, latest amount then", () => {
    const evs = [
      ev("x", "2026-11-01T10:00:00Z", "stage", { status: "open" }),
      ev("x", "2026-11-01T10:00:00Z", "amount", { amount: 100 }),
      ev("x", "2026-11-10T10:00:00Z", "amount", { amount: 300 }),
      ev("x", "2026-11-18T10:00:00Z", "stage", { status: "won" }),
      ev("y", "2026-11-12T10:00:00Z", "stage", { status: "open" }),
    ];
    expect(openValueAt(evs, ["2026-11-05T00:00:00Z", "2026-11-15T00:00:00Z", "2026-11-20T00:00:00Z"])).toEqual([
      { at: "2026-11-05T00:00:00Z", open: 1, value: 100, unpriced: 0 },
      { at: "2026-11-15T00:00:00Z", open: 2, value: 300, unpriced: 1 },
      { at: "2026-11-20T00:00:00Z", open: 1, value: 0, unpriced: 1 },
    ]);
  });
  it("C-FCST-15: each week's open value by the category each deal held then; the parts add up to openValueAt's value", () => {
    const cat = (category: string) => ({ category, reason: "other" });
    const evs = [
      ev("x", "2026-11-01T10:00:00Z", "stage", { status: "open" }),
      ev("x", "2026-11-01T10:00:00Z", "amount", { amount: 100 }),
      ev("x", "2026-11-08T10:00:00Z", "forecast_category", cat("pipeline")),
      ev("x", "2026-11-14T10:00:00Z", "forecast_category", cat("commit")),
      ev("x", "2026-11-18T10:00:00Z", "stage", { status: "won" }),
      ev("y", "2026-11-12T10:00:00Z", "stage", { status: "open" }),
      ev("y", "2026-11-12T10:00:00Z", "amount", { amount: 50 }),
      ev("y", "2026-11-13T10:00:00Z", "forecast_category", { category: "bogus", reason: "other" }),
      ev("z", "2026-11-02T10:00:00Z", "stage", { status: "open" }), // never priced: in no part
    ];
    const ends = ["2026-11-05T00:00:00Z", "2026-11-10T00:00:00Z", "2026-11-15T00:00:00Z", "2026-11-20T00:00:00Z"];
    const w = categoryValueAt(evs, ends);
    expect(w.map((x) => [x.none, x.pipeline, x.commit, x.best_case, x.omitted])).toEqual([[100, 0, 0, 0, 0], [0, 100, 0, 0, 0], [50, 0, 100, 0, 0], [50, 0, 0, 0, 0]]);
    const open = openValueAt(evs, ends);
    w.forEach((x, i) => expect(x.none + x.pipeline + x.commit + x.best_case + x.omitted).toBe(open[i]!.value));
  });
  it("C-DASH-21: pipeline created per week — deals added in each week, their value at its end; added-and-closed still counts", () => {
    const evs = [
      ev("a", "2026-11-03T10:00:00Z", "stage", { status: "open" }),
      ev("a", "2026-11-03T10:00:01Z", "amount", { amount: 100 }),
      ev("b", "2026-11-10T10:00:00Z", "stage", { status: "open" }),
      ev("b", "2026-11-12T10:00:00Z", "amount", { amount: 300 }),
      ev("b", "2026-11-20T10:00:00Z", "amount", { amount: 999 }),
      ev("c", "2026-11-11T10:00:00Z", "stage", { status: "open" }),
      ev("c", "2026-11-12T10:00:00Z", "stage", { status: "won" }),
      ev("d", "2026-11-18T10:00:00Z", "stage", { status: "open" }),
    ];
    const w = createdByWeek(evs, ["2026-11-09T00:00:00Z", "2026-11-16T00:00:00Z", "2026-11-23T00:00:00Z"]);
    expect(w.map((x) => [x.created, x.value, x.unpriced])).toEqual([[1, 100, 0], [2, 300, 1], [1, 0, 1]]);
    expect(createdByWeek([], ["2026-11-23T00:00:00Z"])).toEqual([{ at: "2026-11-23T00:00:00Z", created: 0, value: 0, unpriced: 0 }]);
  });
  it("the funnel counts open deals per stage name, spelling-insensitive", () => {
    expect(stageFunnel([
      { status: "open", stageLabel: "Demo", amount: 100 },
      { status: "open", stageLabel: "demo ", amount: 50 },
      { status: "open", stageLabel: null, amount: null },
      { status: "won", stageLabel: "Demo", amount: 999 },
    ])).toEqual([{ stage: "Demo", count: 2, value: 150 }, { stage: "No stage", count: 1, value: 0 }]);
  });
});
