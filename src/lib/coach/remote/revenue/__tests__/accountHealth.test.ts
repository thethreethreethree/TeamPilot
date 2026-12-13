import { describe, it, expect } from "vitest";
import { accountBasisKey, accountHealth, basisSessions, expansionAsked, expansionSignals, HEALTH_MARK, parseAccountBrief, type Signal } from "../accountBrief";
import type { CallLines } from "../playbook";

/** Account health (Gong gap C-ACCT-06): cited signals only, and a stated rule — never the model's own verdict. */
const calls: CallLines[] = [
  { sessionId: "s2", startedAt: "2026-12-10T10:00:00Z", lines: [{ seq: 1, speaker: "customer", text: "We're also talking to Acme.", atMs: 2000 }, { seq: 2, speaker: "customer", text: "Budget got cut.", atMs: 9000 }] },
  { sessionId: "s1", startedAt: "2026-12-01T10:00:00Z", lines: [{ seq: 4, speaker: "customer", text: "Our VP loves this.", atMs: 3000 }] },
];
const sig = (kind: Signal["kind"], direction: Signal["direction"]): Signal => ({ kind, direction, text: "x", cites: [{ sessionId: "s1", seq: 4, atMs: 3000 }] });

describe("parseAccountBrief — signals", () => {
  it("keeps a signal with a known kind, a direction and a real line; drops the rest", () => {
    const raw = JSON.stringify({
      standing: "Evaluating vendors.",
      happened: [],
      risks: [],
      next: [],
      signals: [
        { kind: "competitor", direction: "risk", text: "Acme is in the running.", cites: [{ call: "C1", seq: 1 }] },
        { kind: "champion", direction: "positive", text: "The VP backs us.", cites: [{ call: "C2", seq: 4 }] },
        { kind: "budget", direction: "risk", text: "Uncited.", cites: [] },
        { kind: "weather", direction: "risk", text: "Unknown kind.", cites: [{ call: "C1", seq: 2 }] },
        { kind: "budget", direction: "maybe", text: "No direction.", cites: [{ call: "C1", seq: 2 }] },
      ],
    });
    const b = parseAccountBrief(raw, calls)!;
    expect(b.signals!.map((s) => [s.kind, s.direction, s.cites[0]!.sessionId])).toEqual([["competitor", "risk", "s2"], ["champion", "positive", "s1"]]);
    // A cited signal backs the standing line even with no other point.
    expect(b.standing).toBe("Evaluating vendors.");
  });
  it("no cited signal and no point: the standing line goes, as in the deal brief", () => {
    expect(parseAccountBrief(JSON.stringify({ standing: "Great!", happened: [], risks: [], next: [], signals: [] }), calls)).toMatchObject({ standing: "", signals: [] });
  });
});

describe("expansion openings (C-ACCT-09)", () => {
  it("kept when positive and cited; one sent as a risk is dropped (the kind was mixed up)", () => {
    const raw = JSON.stringify({
      standing: "Growing.", happened: [], risks: [], next: [],
      signals: [
        { kind: "expansion", direction: "positive", text: "Support wants it too.", cites: [{ call: "C2", seq: 4 }] },
        { kind: "expansion", direction: "risk", text: "Wrong way round.", cites: [{ call: "C1", seq: 2 }] },
        { kind: "expansion", direction: "positive", text: "Uncited.", cites: [] },
      ],
    });
    const b = parseAccountBrief(raw, calls)!;
    expect(expansionSignals(b).map((x) => x.text)).toEqual(["Support wants it too."]);
    expect(accountHealth(b)?.verdict).toBe("healthy");
  });
  it("only a v2 brief was asked: a v1 brief's silence is not 'no opening'", () => {
    expect(expansionAsked(`s1:1,${HEALTH_MARK}`)).toBe(true);
    expect(expansionAsked("s1:1,#health-v1")).toBe(false);
    expect(expansionAsked("s1:1")).toBe(false);
    expect(expansionAsked("s1:1,#health-v12")).toBe(true);
  });
});

describe("accountHealth — the stated rule", () => {
  it("risks of two kinds → at risk; one kind → watch (however many signals)", () => {
    expect(accountHealth({ signals: [sig("competitor", "risk"), sig("budget", "risk"), sig("champion", "positive")] })?.verdict).toBe("at_risk");
    expect(accountHealth({ signals: [sig("budget", "risk"), sig("budget", "risk"), sig("champion", "positive")] })?.verdict).toBe("watch");
  });
  it("no risk with a positive → healthy; no signal → unknown, never healthy", () => {
    expect(accountHealth({ signals: [sig("sentiment", "positive")] })).toEqual({ verdict: "healthy", riskKinds: [], positives: 1 });
    expect(accountHealth({ signals: [] })?.verdict).toBe("unknown");
  });
  it("a brief written before health existed has no verdict at all (null), not 'unknown'", () => {
    expect(accountHealth({})).toBeNull();
    expect(accountHealth(null)).toBeNull();
  });
});

describe("the health basis", () => {
  it("marks the basis so older briefs read as stale, and the mark is never taken for a call", () => {
    const basis = accountBasisKey([{ sessionId: "s1", version: 2 }, { sessionId: "s2", version: 1 }]);
    expect(basis).toBe(`s1:2,s2:1,${HEALTH_MARK}`);
    expect(basisSessions(basis)).toEqual(["s1", "s2"]);
    expect(basis).not.toBe("s1:2,s2:1");
  });
});
