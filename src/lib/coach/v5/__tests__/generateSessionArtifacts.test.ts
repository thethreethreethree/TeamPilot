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
vi.mock("@/lib/coach/remote/callBrief", () => ({ runCallBrief: vi.fn(async () => null) }));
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

  it("claims sales_dissect and sales_summary for this call, with the routes' stale window, and gives both back", async () => {
    all();
    await generateSessionArtifacts(args);
    await flush();
    expect(runClaims.calls).toEqual([
      { key: "sales_dissect:sess1", staleMs: (DISSECT_ROUTE_MAX_S + 60) * 1000 },
      { key: "sales_summary:sess1", staleMs: (SUMMARIZE_ROUTE_MAX_S + 60) * 1000 },
    ]);
    expect([...runClaims.released].sort()).toEqual(["sales_dissect:sess1", "sales_summary:sess1"]);
  });

  it("a dissect a press is running is skipped, not run again, and is not recorded as empty", async () => {
    all();
    runClaims.taken.add("sales_dissect:sess1");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await generateSessionArtifacts(args);
    expect(runAndStoreDissect).not.toHaveBeenCalled();
    expect(out.dissect).toBeNull();
    expect(out.summary).toBe("s");
    expect(err.mock.calls.map((c) => String(c[0])).some((l) => l.includes("produced nothing") && l.includes("dissect"))).toBe(false);
    err.mockRestore();
    await flush();
    expect(runClaims.released).toEqual(["sales_summary:sess1"]);
  });

  it("a summary a press is running skips the summary, moments, pivot and intel", async () => {
    all();
    runClaims.taken.add("sales_summary:sess1");
    const out = await generateSessionArtifacts(args);
    for (const fn of [runAndStoreSummary, runAndStoreMoments, runAndStorePivot, runAndStoreIntel]) expect(fn).not.toHaveBeenCalled();
    expect(out).toEqual({ dissect: { hasSignal: true }, summary: null, moments: [], pivot: null, intel: null });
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
});
