// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { REFRESH_FAILED, useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import { KEPT_CLAUSE, loadErrorSuffix } from "@/lib/finance/loadErrorText";
import { ServerSaid } from "@/lib/finance/getJson";

/** The page's load function, from its declaration to its dependency list. */
/**
 * True when the try block re-checks the newest load after its last await (the answer, not the failure), BEFORE it
 * sets anything: a check placed below the setters lets an older answer land and does nothing (cross-exam round 6).
 * No state is set between two awaits without that check either, and comments are ignored (cross-exam round 7).
 */
function answerChecked(body: string): boolean {
  // Comments are not code: an "await" or a check written inside one proves nothing (cross-exam round 7).
  const code = body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const tryPart = code.split(/\n\s*\} catch/)[0]!;
  const first = tryPart.indexOf("await ");
  if (first < 0) return false;
  // Each stretch from one await to the next may set state only after the newest-load check, and the last stretch
  // must have that check: a setter between two awaits lets an older answer set it too (cross-exam round 7).
  const stretches = tryPart.slice(first).split(/(?=\bawait )/);
  return stretches.every((part, i) => {
    const guard = part.search(/\n\s*if \(!isLatest\(\)\) return SUPERSEDED;/);
    const setter = part.search(/\bset[A-Z]\w*\(|\brefused\(/);
    if (i === stretches.length - 1 && guard < 0) return false;
    return setter < 0 || (guard >= 0 && guard < setter);
  });
}
function loadBody(src: string): string {
  const i = src.indexOf("const load = useCallback(async () => {");
  if (i < 0) return "";
  return src.slice(i, src.indexOf("}, [", i)).trimEnd();
}

describe("useLoadFailure", () => {
  it("a first load that fails hands over to the could-not-load panel", () => {
    const setLoadError = vi.fn();
    const setLoadFailed = vi.fn();
    const { result } = renderHook(() => useLoadFailure(false, setLoadError, setLoadFailed));
    result.current();
    expect(setLoadFailed).toHaveBeenCalledWith(true);
    // No reason of its own: any earlier one is cleared (supervisor round 9).
    expect(setLoadError).toHaveBeenCalledWith("");
  });

  it("a later load that fails keeps the page and names it possibly out of date", () => {
    const setLoadError = vi.fn();
    const setLoadFailed = vi.fn();
    const { result, rerender } = renderHook(({ loaded }) => useLoadFailure(loaded, setLoadError, setLoadFailed), {
      initialProps: { loaded: false },
    });
    rerender({ loaded: true });
    result.current();
    expect(setLoadError).toHaveBeenCalledWith(REFRESH_FAILED);
    expect(setLoadFailed).not.toHaveBeenCalled();
  });

  it("a later load the route refused in its own words says those words; any other failure stays generic (cross-exam 2026-12-24)", () => {
    const setLoadError = vi.fn();
    const setLoadFailed = vi.fn();
    const { result, rerender } = renderHook(({ loaded }) => useLoadFailure(loaded, setLoadError, setLoadFailed), {
      initialProps: { loaded: false },
    });
    // The first load: a failure with no sentence of its own clears the reason; a refusal hands its sentence to the
    // panel; a bare failure after the refusal clears it again (supervisor round 9).
    result.current(new Error("/api/finance/ap/bills answered 500"));
    expect(setLoadFailed).toHaveBeenCalledWith(true);
    expect(setLoadError).toHaveBeenLastCalledWith("");
    result.current(new ServerSaid("You do not have access to this."));
    expect(setLoadFailed).toHaveBeenCalledTimes(2);
    expect(setLoadError).toHaveBeenLastCalledWith("You do not have access to this.");
    result.current(new TypeError("Failed to fetch"));
    expect(setLoadError).toHaveBeenLastCalledWith("");
    result.current(new ServerSaid("You do not have access to this."));
    rerender({ loaded: true });
    result.current(new ServerSaid("You do not have access to this."));
    expect(setLoadError).toHaveBeenLastCalledWith(`You do not have access to this. ${KEPT_CLAUSE}`);
    result.current(new Error("/api/finance/ap/bills answered 500"));
    expect(setLoadError).toHaveBeenLastCalledWith(REFRESH_FAILED);
    result.current(new TypeError("Failed to fetch"));
    expect(setLoadError).toHaveBeenLastCalledWith(REFRESH_FAILED);
  });

  it("returns the same callback on every render, so pages can list it as a dependency without re-running loads", () => {
    const setLoadError = vi.fn();
    const setLoadFailed = vi.fn();
    const { result, rerender } = renderHook(({ loaded }) => useLoadFailure(loaded, setLoadError, setLoadFailed), {
      initialProps: { loaded: false },
    });
    const first = result.current;
    rerender({ loaded: false });
    rerender({ loaded: true });
    expect(result.current).toBe(first);
  });

  it("reads as one sentence under a banner", () => {
    expect(`Could not load your cards${loadErrorSuffix(REFRESH_FAILED, "your cards")}.`).toBe(
      "Could not load your cards: the last refresh did not finish. What is shown is from the last load and may be out of date.",
    );
  });
});

describe("useRefusedLoad", () => {
  it("before anything is shown, the server's sentence is the whole reason", () => {
    const setLoadError = vi.fn();
    const { result } = renderHook(() => useRefusedLoad(false, setLoadError));
    result.current("You do not have access to this.");
    expect(setLoadError).toHaveBeenCalledWith("You do not have access to this.");
  });

  it("once figures are shown, it adds that they may be out of date, and keeps one identity", () => {
    const setLoadError = vi.fn();
    const { result, rerender } = renderHook(({ loaded }) => useRefusedLoad(loaded, setLoadError), { initialProps: { loaded: false } });
    const first = result.current;
    rerender({ loaded: true });
    expect(result.current).toBe(first);
    result.current("You do not have access to this.");
    expect(setLoadError).toHaveBeenCalledWith("You do not have access to this. What is shown is from the last load and may be out of date");
  });
});

describe("every banner page answers a refusal through useRefusedLoad", () => {
  // Any banner value built from an answer's error goes through refused(): j.error, String(j.error), r.error || p.error …
  // (cross-examination 2026-12-24: the first version knew only the shapes (j|r|o|a).error).
  it("no banner page sets a server refusal straight into its banner", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const root = "src/app/dashboard/finance";
    const raw: string[] = [];
    for (const d of readdirSync(root)) {
      const p = `${root}/${d}/page.tsx`;
      if (!existsSync(p)) continue;
      const src = readFileSync(p, "utf8");
      if (!/useLoadFailure\(loaded, setLoadError,/.test(src)) continue;
      if (/setLoadError\([^;\n]*\berror\b/.test(src)) raw.push(d);
    }
    expect(raw).toEqual([]);
  });
});

describe("the hook reports into something a person sees", () => {
  it("every useLoadFailure call reports into the page banner or the stale notice, never a named or inline no-op", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const root = "src/app/dashboard/finance";
    const odd: string[] = [];
    for (const d of readdirSync(root)) {
      const p = `${root}/${d}/page.tsx`;
      if (!existsSync(p)) continue;
      for (const m of readFileSync(p, "utf8").matchAll(/useLoadFailure\(([^)]*)\)/g)) {
        if (!/^\s*loaded,\s*(setLoadError|setStaleNote),\s*setLoadFailed\s*$/.test(m[1]!)) odd.push(`${d}: ${m[1]}`);
      }
    }
    expect(odd).toEqual([]);
  });

  it("every could-not-load panel is given the reason the hook sets on a first load (supervisor round 7, 2026-12-24)", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const root = "src/app/dashboard/finance";
    const missing: string[] = [];
    let pages = 0;
    for (const d of readdirSync(root)) {
      const p = `${root}/${d}/page.tsx`;
      if (!existsSync(p)) continue;
      const src = readFileSync(p, "utf8");
      const hook = /useLoadFailure\(loaded, set([A-Za-z]+),/.exec(src);
      if (!hook || !src.includes("<FinanceLoadFailed")) continue;
      pages += 1;
      const name = hook[1] ?? "";
      const state = name.charAt(0).toLowerCase() + name.slice(1);
      if (!new RegExp(`<FinanceLoadFailed [^>]*reason=\\{${state}\\}`).test(src)) missing.push(`${d}: panel not given ${state}`);
    }
    expect(missing).toEqual([]);
    expect(pages).toBe(25);
  });

  it("every page that reports into the stale notice draws it and clears it on a good load", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const root = "src/app/dashboard/finance";
    const missing: string[] = [];
    let pages = 0;
    for (const d of readdirSync(root)) {
      const p = `${root}/${d}/page.tsx`;
      if (!existsSync(p)) continue;
      const src = readFileSync(p, "utf8");
      if (!/useLoadFailure\(loaded, setStaleNote,/.test(src)) continue;
      pages += 1;
      // A page that draws the notice above its could-not-load panel hides it before the first load, so the reason the
      // panel now shows is not said twice (supervisor round 7, 2026-12-24).
      const notice = /<FinanceStaleNotice reason=\{(?:loadFailed \? null : )?staleNote\}/;
      if (!notice.test(src)) missing.push(`${d}: not drawn`);
      if (!/setStaleNote\(null\)/.test(src)) missing.push(`${d}: never cleared`);
      // Try again on the notice runs the page load again (supervisor 2026-12-24): no whole-page reload needed.
      if (!/<FinanceStaleNotice reason=\{(?:loadFailed \? null : )?staleNote\}[^>]*onRetry=\{\(\) => load\(\)\}/.test(src)) missing.push(`${d}: no Try again`);
      // That Try again can overlap a newer refresh, so only the newest load may set data or clear the notice.
      // Read inside the load body only, so a guard elsewhere in the file cannot stand in for it (cross-exam 2026-12-24).
      const body = loadBody(src);
      if (!/^const load = useCallback\(async \(\) => \{\s*const isLatest = latest\(\);/.test(body)) missing.push(`${d}: load does not start by taking its turn`);
      if (!/const latest = useLatestOnly\(\);/.test(src)) missing.push(`${d}: latest is not useLatestOnly`);
      // Every answer and every failure is checked against the newest load before it is used. The answer's check is
      // looked for in the try block, after its last await, so the check in the catch cannot stand in (cross-exam round 5).
      if (!answerChecked(body)) missing.push(`${d}: an older answer can land last`);
      if (!/catch \(e\) \{\s*if \(!isLatest\(\)\) return SUPERSEDED;\s*loadFailure\(e\);/.test(body)) missing.push(`${d}: an older failure can set the notice`);
      if (/finally \{(?!\s*if \(isLatest\(\)\))/.test(body)) missing.push(`${d}: finally runs for an older load`);
    }
    expect(missing).toEqual([]);
    expect(pages).toBe(11);
  });

  it("the banner pages whose failure lines have Try again keep only the newest load (supervisor 2026-12-24)", async () => {
    const { readFileSync } = await import("node:fs");
    const missing: string[] = [];
    for (const d of ["collections", "controls", "forecast", "anomalies", "assets", "cards", "cost-per-outcome", "inventory", "opening-balances", "payroll", "reports", "schedules", "segments", "unit-economics"]) {
      const src = readFileSync(`src/app/dashboard/finance/${d}/page.tsx`, "utf8");
      const body = loadBody(src);
      if (!/^const load = useCallback\(async \(\) => \{\s*const isLatest = (?:latest|newestLoad)\(\);\s*try \{/.test(body)) missing.push(`${d}: not all of the load is guarded`);
      // The turn-taker is the real one, not a stand-in that always says "newest" (cross-exam round 8).
      if (!/const (?:latest|newestLoad) = useLatestOnly\(\);/.test(src)) missing.push(`${d}: latest is not useLatestOnly`);
      if (!answerChecked(body)) missing.push(`${d}: an older answer can land last`);
      // Only comments may come before the guard in the catch: a setter there would run for an older load (cross-exam round 8).
      if (!/catch \(e\) \{(?:\s*\/\/[^\n]*)*\s*if \(isLatest\(\)\) throw e;\s*return SUPERSEDED;\s*\}\s*$/.test(body)) missing.push(`${d}: an older failure can set the banner`);
    }
    expect(missing).toEqual([]);
  });
});

describe("every finance page goes through useLoadFailure", () => {
  it("no page sets loadFailed by hand, so no refresh can wipe what is on screen", async () => {
    const { readdirSync, readFileSync, existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = join(process.cwd(), "src/app/dashboard/finance");
    const offenders: string[] = [];
    let users = 0;
    for (const name of readdirSync(dir)) {
      const page = join(dir, name, "page.tsx");
      if (!existsSync(page)) continue;
      const src = readFileSync(page, "utf8");
      // Any spelling of a direct set (cross-examination 2026-12-24: `setLoadFailed( true)` and `setLoadFailed(!0)` passed).
      if (/setLoadFailed\(\s*(?:true|!0|!false)\s*\)/.test(src)) offenders.push(name);
      // The hook given a do-nothing reporter would swallow a failed refresh in silence.
      if (/useLoadFailure\(\s*loaded\s*,\s*\(\)\s*=>/.test(src)) offenders.push(`${name} (silent reporter)`);
      if (src.includes("useLoadFailure(")) users += 1;
    }
    expect(offenders).toEqual([]);
    expect(users).toBeGreaterThanOrEqual(26);
  });

  it("every page banner that says the page could not load offers Try again, which runs the page load (2026-12-24)", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const root = "src/app/dashboard/finance";
    const missing: string[] = [];
    let pages = 0;
    for (const d of readdirSync(root)) {
      const p = `${root}/${d}/page.tsx`;
      if (!existsSync(p)) continue;
      const src = readFileSync(p, "utf8");
      if (!/useLoadFailure\(loaded, setLoadError,/.test(src)) continue;
      pages += 1;
      const banner = /\{loadError && \(\s*<(\w+)([^\n]*)/.exec(src);
      if (!banner) missing.push(`${d}: no banner`);
      else if (banner[1] !== "LoadFailedLine" || !/onRetry=\{\(\) => load\([^)]*\)\.catch\(loadFailure\)\}/.test(banner[2]!)) missing.push(`${d}: banner without Try again`);
    }
    expect(missing).toEqual([]);
    expect(pages).toBe(15);
  });
});
