import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * generateSessionArtifacts — the shared post-call generation for a Sales Coach session (finalize + the
 * uploaded-recording label path both call it). Its LOAD-BEARING property is RESILIENCE: each of the five
 * engines is wrapped in `.catch(fallback)`, so one engine failing or hanging degrades to its fallback WITHOUT
 * dropping the others. Without that, a single rejection would reject the `Promise.all` and lose EVERY artifact
 * (the finalize comment states exactly this). The route tests MOCK this helper (they only assert it is called),
 * so this resilience contract is untested there — hence this direct unit test.
 *
 * withEngineTimeout is stubbed to pass the promise through: the timeout race is orthogonal to the .catch
 * fallback logic under test, and stubbing it avoids leaving a real timer pending in the test env.
 */
vi.mock("@/lib/coach/v5/engineTimeout", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coach/v5/engineTimeout")>()),
  withEngineTimeout: (p: Promise<unknown>) => p,
}));
vi.mock("@/lib/coach/remote/trackerScan", () => ({ scanSessionTrackers: vi.fn(async () => 0) }));
vi.mock("@/lib/coach/remote/interactionStats", () => ({ storeInteractionStats: vi.fn(async () => null) }));
vi.mock("@/lib/coach/remote/followThrough", () => ({ runFollowThrough: vi.fn(async () => null) }));
vi.mock("@/lib/coach/remote/callBrief", () => ({ runCallBrief: vi.fn(async () => null), runCallBriefOnce: vi.fn(async () => null) }));
vi.mock("@/lib/coach/v5/salesDissect", () => ({ runAndStoreDissect: vi.fn() }));
vi.mock("@/lib/coach/v5/salesSummary", () => ({ runAndStoreSummary: vi.fn() }));
vi.mock("@/lib/coach/v5/salesPivot", () => ({ runAndStorePivot: vi.fn() }));
vi.mock("@/lib/coach/v5/salesMoments", () => ({ runAndStoreMoments: vi.fn() }));
vi.mock("@/lib/coach/v5/salesIntel", () => ({ runAndStoreIntel: vi.fn() }));
// The run claims (review round 43): each key resolves to a release, or null when a press's run holds it.
const runClaims = vi.hoisted(() => ({
  taken: new Set<string>(),
  calls: [] as Array<{ key: string; staleMs: number }>,
  released: [] as string[],
}));
vi.mock("@/lib/api/aiRunClaim", () => ({
  aiRunStaleMs: (s: number) => (s + 60) * 1000,
  claimServerRun: vi.fn(async (a: { key: string; staleMs: number }) => {
    runClaims.calls.push({ key: a.key, staleMs: a.staleMs });
    if (runClaims.taken.has(a.key)) return null;
    return async () => {
      runClaims.released.push(a.key);
    };
  }),
}));

import { runAndStoreDissect } from "@/lib/coach/v5/salesDissect";
import { runAndStoreSummary } from "@/lib/coach/v5/salesSummary";
import { runAndStorePivot } from "@/lib/coach/v5/salesPivot";
import { runAndStoreMoments } from "@/lib/coach/v5/salesMoments";
import { runAndStoreIntel } from "@/lib/coach/v5/salesIntel";
import { generateSessionArtifacts, DISSECT_ROUTE_MAX_S, SUMMARIZE_ROUTE_MAX_S } from "../generateSessionArtifacts";
import { SESSION_RUN_HOLDER_MAX_S } from "../sessionRunWindow";
import { readFileSync } from "node:fs";
import path from "node:path";

const mock = (fn: unknown) => fn as unknown as ReturnType<typeof vi.fn>;
const session = { clientLabel: "Acme", context: "in_person" as const, outcome: null, sessionKind: "sales" };
const segments = [{ speaker: "agent", text: "Hi", seq: 0 }] as never;
const args = { companyId: "co1", actorId: "rep1", sessionId: "sess1", session, segments };

beforeEach(() => {
  vi.clearAllMocks();
  runClaims.taken.clear();
  runClaims.calls.length = 0;
  runClaims.released.length = 0;
});

describe("generateSessionArtifacts", () => {
  it("runs all five engines with the session-scoped args and returns their results", async () => {
    mock(runAndStoreDissect).mockResolvedValue({ hasSignal: true });
    mock(runAndStoreSummary).mockResolvedValue("summary text");
    mock(runAndStoreMoments).mockResolvedValue([{ m: 1 }]);
    mock(runAndStorePivot).mockResolvedValue({ p: 1 });
    mock(runAndStoreIntel).mockResolvedValue({ i: 1 });

    const out = await generateSessionArtifacts(args);
    expect(out).toEqual({
      dissect: { hasSignal: true },
      summary: "summary text",
      moments: [{ m: 1 }],
      pivot: { p: 1 },
      intel: { i: 1 },
    });
    // Arg wiring: dissect gets the session title + context; moments/pivot get the outcome; every engine gets
    // the tenant/actor/session/segments. A silent arg drop (e.g. losing `outcome`) would change the result.
    expect(mock(runAndStoreDissect)).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: "co1",
        actorId: "rep1",
        sessionId: "sess1",
        sessionTitle: "Acme",
        context: "in_person",
        segments,
      })
    );
    expect(mock(runAndStoreMoments)).toHaveBeenCalledWith(
      expect.objectContaining({ context: "in_person", outcome: null })
    );
    expect(mock(runAndStorePivot)).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: null })
    );
  });

  it("is resilient — one engine THROWING does not drop the others (the .catch contract)", async () => {
    // The reason each engine is wrapped in .catch(fallback): without it, this rejection would reject the
    // Promise.all and lose EVERY artifact. Summary throws; the other four must still come through.
    mock(runAndStoreDissect).mockResolvedValue({ hasSignal: true });
    mock(runAndStoreSummary).mockRejectedValue(new Error("LLM 500"));
    mock(runAndStoreMoments).mockResolvedValue([{ m: 1 }]);
    mock(runAndStorePivot).mockResolvedValue({ p: 1 });
    mock(runAndStoreIntel).mockResolvedValue({ i: 1 });

    const out = await generateSessionArtifacts(args); // must NOT reject
    expect(out.summary).toBeNull(); // the failed engine degrades to its fallback
    expect(out.dissect).toEqual({ hasSignal: true }); // the others are intact
    expect(out.moments).toEqual([{ m: 1 }]);
    expect(out.pivot).toEqual({ p: 1 });
    expect(out.intel).toEqual({ i: 1 });
  });

  it("logs WHY a throwing engine failed, so a silent empty result is diagnosable (review 2026-12-15)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mock(runAndStoreDissect).mockResolvedValue({ hasSignal: true });
    mock(runAndStoreSummary).mockRejectedValue(new Error("provider 503 from summary"));
    mock(runAndStoreMoments).mockResolvedValue([{ m: 1 }]);
    mock(runAndStorePivot).mockResolvedValue({ p: 1 });
    mock(runAndStoreIntel).mockResolvedValue({ i: 1 });

    await generateSessionArtifacts(args);
    const lines = err.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes("summary failed") && l.includes("provider 503 from summary"))).toBe(true);
    err.mockRestore();
  });

  it("moments falls back to [] (not null) when ITS engine throws — the one distinct fallback", async () => {
    mock(runAndStoreDissect).mockResolvedValue(null);
    mock(runAndStoreSummary).mockResolvedValue(null);
    mock(runAndStoreMoments).mockRejectedValue(new Error("boom"));
    mock(runAndStorePivot).mockResolvedValue(null);
    mock(runAndStoreIntel).mockResolvedValue(null);

    const out = await generateSessionArtifacts(args);
    expect(out.moments).toEqual([]); // moments' fallback is [], distinct from the others' null
    expect(out.dissect).toBeNull();
  });

  it("survives EVERY engine throwing — returns all fallbacks, never rejects", async () => {
    mock(runAndStoreDissect).mockRejectedValue(new Error("x"));
    mock(runAndStoreSummary).mockRejectedValue(new Error("x"));
    mock(runAndStoreMoments).mockRejectedValue(new Error("x"));
    mock(runAndStorePivot).mockRejectedValue(new Error("x"));
    mock(runAndStoreIntel).mockRejectedValue(new Error("x"));

    const out = await generateSessionArtifacts(args);
    expect(out).toEqual({ dissect: null, summary: null, moments: [], pivot: null, intel: null });
  });
});

/** 2026-10-09: sales coaching on sales calls only. A meeting or huddle runs no engine and gets the empty values. */
describe("generateSessionArtifacts — not a sales call", () => {
  it.each(["meeting", "huddle"])("a %s runs no engine at all", async (kind) => {
    const out = await generateSessionArtifacts({ ...args, session: { ...session, sessionKind: kind } });
    expect(out).toEqual({ dissect: null, summary: null, moments: [], pivot: null, intel: null });
    for (const fn of [runAndStoreDissect, runAndStoreSummary, runAndStoreMoments, runAndStorePivot, runAndStoreIntel]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});

/**
 * Review round 43: a server-started run took no claim, so a press during finalize paid for the same dissect or summary
 * twice. It now takes the same keys a press takes, skips (not fails) a key a press's run holds, and gives each claim
 * back once its engines have settled.
 */
describe("generateSessionArtifacts — the run claims a press shares", () => {
  const all = () => {
    mock(runAndStoreDissect).mockResolvedValue({ hasSignal: true });
    mock(runAndStoreSummary).mockResolvedValue("s");
    mock(runAndStoreMoments).mockResolvedValue([{ m: 1 }]);
    mock(runAndStorePivot).mockResolvedValue({ p: 1 });
    mock(runAndStoreIntel).mockResolvedValue({ i: 1 });
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("claims sales_dissect and sales_summary for this call, with the window every holder shares, and gives both back", async () => {
    all();
    await generateSessionArtifacts(args);
    await flush();
    expect(runClaims.calls).toEqual([
      { key: "sales_dissect:sess1", staleMs: (SESSION_RUN_HOLDER_MAX_S + 60) * 1000 },
      { key: "sales_summary:sess1", staleMs: (SESSION_RUN_HOLDER_MAX_S + 60) * 1000 },
    ]);
    expect([...runClaims.released].sort()).toEqual(["sales_dissect:sess1", "sales_summary:sess1"]);
  });

  it("finalize or the backfill (skipIfHeld): a dissect a press is running is skipped, not run again, and is not recorded as empty", async () => {
    all();
    runClaims.taken.add("sales_dissect:sess1");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await generateSessionArtifacts({ ...args, skipIfHeld: true });
    // The skip is logged, never silent (review round 45).
    expect(warn.mock.calls.map((c) => String(c[0])).some((l) => l.includes("skipped") && l.includes("engines=dissect"))).toBe(true);
    warn.mockRestore();
    expect(runAndStoreDissect).not.toHaveBeenCalled();
    expect(out.dissect).toBeNull();
    expect(out.summary).toBe("s");
    expect(err.mock.calls.map((c) => String(c[0])).some((l) => l.includes("produced nothing") && l.includes("dissect"))).toBe(false);
    err.mockRestore();
    await flush();
    expect(runClaims.released).toEqual(["sales_summary:sess1"]);
  });

  it("finalize or the backfill (skipIfHeld): a summary a press is running skips the summary, moments, pivot and intel", async () => {
    all();
    runClaims.taken.add("sales_summary:sess1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await generateSessionArtifacts({ ...args, skipIfHeld: true });
    warn.mockRestore();
    for (const fn of [runAndStoreSummary, runAndStoreMoments, runAndStorePivot, runAndStoreIntel]) expect(fn).not.toHaveBeenCalled();
    expect(out).toEqual({ dissect: { hasSignal: true }, summary: null, moments: [], pivot: null, intel: null });
  });

  // Cross-exam round 45: the summary half of the skip had no test, so a skip of any of the four recorded as "produced
  // nothing" (a false coach.engines_empty), or a skip of only some of them, passed.
  it("skipIfHeld: none of the four skipped engines is recorded as empty, and only the dissect claim this run took is given back", async () => {
    all();
    runClaims.taken.add("sales_summary:sess1");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await generateSessionArtifacts({ ...args, skipIfHeld: true });
    expect(warn.mock.calls.map((c) => String(c[0])).some((l) => l.includes("skipped") && l.includes("engines=summary,moments,pivot,intel"))).toBe(true);
    expect(err.mock.calls.map((c) => String(c[0])).some((l) => l.includes("produced nothing"))).toBe(false);
    err.mockRestore();
    warn.mockRestore();
    await flush();
    expect(runClaims.released).toEqual(["sales_dissect:sess1"]);
  });

  // Cross-exam round 45: the summary claim covers what the summarize route writes, all four. Given back when the summary
  // alone settled, a press would pay again for moments, pivot and intel still running.
  it("the summary claim is held until the summary, moments, pivot and intel have all settled", async () => {
    all();
    const finish: Record<string, (v: unknown) => void> = {};
    mock(runAndStoreMoments).mockReturnValue(new Promise((r) => (finish.moments = r)));
    mock(runAndStorePivot).mockReturnValue(new Promise((r) => (finish.pivot = r)));
    mock(runAndStoreIntel).mockReturnValue(new Promise((r) => (finish.intel = r)));
    const run = generateSessionArtifacts(args);
    for (const k of ["moments", "pivot", "intel"]) {
      await flush();
      expect(runClaims.released, k).not.toContain("sales_summary:sess1");
      finish[k]!(k === "moments" ? [{ m: 1 }] : { x: 1 });
    }
    await run;
    await flush();
    expect(runClaims.released).toContain("sales_summary:sess1");
  });

  /*
    Review round 45: a caller that changed the transcript (an edit, a trim, a relabel, a recovery) must not skip. A press
    that started before the change stores a result read from the old words; skipping left it standing, quoting words a
    manager had trimmed out, with nothing to say so.
  */
  it("a caller that changed the transcript runs every engine even while a press holds both claims, logs it, and releases nothing it does not hold", async () => {
    all();
    runClaims.taken.add("sales_dissect:sess1");
    runClaims.taken.add("sales_summary:sess1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await generateSessionArtifacts(args);
    for (const fn of [runAndStoreDissect, runAndStoreSummary, runAndStoreMoments, runAndStorePivot, runAndStoreIntel]) expect(fn).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ dissect: { hasSignal: true }, summary: "s", moments: [{ m: 1 }], pivot: { p: 1 }, intel: { i: 1 } });
    expect(warn.mock.calls.map((c) => String(c[0])).some((l) => l.includes("running over a held claim") && l.includes("engines=dissect,summary,moments,pivot,intel"))).toBe(true);
    warn.mockRestore();
    await flush();
    // The press's claims are the press's to give back.
    expect(runClaims.released).toEqual([]);
  });

  it("only finalize and the dissect backfill skip a held run; every caller that changed the transcript does not", () => {
    const src = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");
    const skippers = [
      "src/app/api/coach/sales-session/[id]/finalize/route.ts",
      "src/lib/coach/v5/dissectBackfill.ts",
    ];
    const rerunners = [
      "src/app/api/coach/sales-session/[id]/transcript-edit/route.ts",
      "src/app/api/coach/sales-session/[id]/label-transcript/route.ts",
      "src/app/api/coach/sales-session/[id]/attribute-unlabelled/route.ts",
      "src/app/api/coach/remote/settings/vocabulary/reapply/route.ts",
      "src/app/api/coach/remote/[id]/trim/route.ts",
      "src/lib/coach/v5/transcriptRecovery.ts",
    ];
    for (const f of skippers) expect(src(f), f).toMatch(/generateSessionArtifacts\(\{[\s\S]{0,200}skipIfHeld: true/);
    for (const f of rerunners) {
      expect(src(f), f).toMatch(/generateSessionArtifacts\(/);
      expect(src(f), f).not.toMatch(/skipIfHeld/);
    }
  });

  it("a claim is given back only once its engine has settled", async () => {
    all();
    let finish: (v: unknown) => void = () => {};
    mock(runAndStoreDissect).mockReturnValue(new Promise((r) => (finish = r)));
    const run = generateSessionArtifacts(args);
    await flush();
    expect(runClaims.released).not.toContain("sales_dissect:sess1");
    finish({ hasSignal: true });
    await run;
    await flush();
    expect(runClaims.released).toContain("sales_dissect:sess1");
  });

  it("the stale windows follow the dissect and summarize routes' maxDuration", () => {
    const maxOf = (rel: string) => Number(/export const maxDuration = (\d+)/.exec(readFileSync(path.join(process.cwd(), rel), "utf8"))?.[1]);
    expect(maxOf("src/app/api/coach/sales-session/dissect/route.ts")).toBe(DISSECT_ROUTE_MAX_S);
    expect(maxOf("src/app/api/coach/sales-session/[id]/summarize/route.ts")).toBe(SUMMARIZE_ROUTE_MAX_S);
  });

  // Review round 45: every holder of these claims clears a stale one by the same, longest window, or a press clears the
  // server's live claim and pays twice.
  it("every route that runs the post-call generation fits the shared window, and both press routes pass it", () => {
    const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");
    const hosts = [
      "src/app/api/coach/sales-session/[id]/finalize/route.ts",
      "src/app/api/coach/sales-session/[id]/auto-recover/route.ts",
      "src/app/api/coach/sales-session/[id]/transcript-edit/route.ts",
      "src/app/api/coach/sales-session/[id]/label-transcript/route.ts",
      "src/app/api/coach/sales-session/[id]/attribute-unlabelled/route.ts",
      "src/app/api/coach/sales-session/backfill-dissects/route.ts",
      "src/app/api/coach/sales-session/backfill-dissects-cron/route.ts",
      "src/app/api/coach/sales-session/recover-transcripts-cron/route.ts",
      "src/app/api/coach/remote/settings/vocabulary/reapply/route.ts",
      "src/app/api/coach/remote/[id]/trim/route.ts",
    ];
    for (const h of hosts) {
      const max = Number(/export const maxDuration = (\d+)/.exec(read(h))?.[1]);
      expect(max, h).toBeGreaterThan(0);
      expect(max, h).toBeLessThanOrEqual(SESSION_RUN_HOLDER_MAX_S);
    }
    expect(DISSECT_ROUTE_MAX_S).toBeLessThanOrEqual(SESSION_RUN_HOLDER_MAX_S);
    expect(SUMMARIZE_ROUTE_MAX_S).toBeLessThanOrEqual(SESSION_RUN_HOLDER_MAX_S);
    for (const p of ["src/app/api/coach/sales-session/dissect/route.ts", "src/app/api/coach/sales-session/[id]/summarize/route.ts"]) {
      expect(read(p), p).toMatch(/withAiRunClaim\(\s*\{ key: `sales_(dissect|summary):[^\n]*holderMaxSeconds: SESSION_RUN_HOLDER_MAX_S \}/);
    }
  });
});
