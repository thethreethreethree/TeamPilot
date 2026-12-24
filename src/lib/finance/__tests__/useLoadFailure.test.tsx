// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { REFRESH_FAILED, useLoadFailure, useRefusedLoad } from "@/lib/finance/useLoadFailure";
import { loadErrorSuffix } from "@/lib/finance/loadErrorText";

describe("useLoadFailure", () => {
  it("a first load that fails hands over to the could-not-load panel", () => {
    const setLoadError = vi.fn();
    const setLoadFailed = vi.fn();
    const { result } = renderHook(() => useLoadFailure(false, setLoadError, setLoadFailed));
    result.current();
    expect(setLoadFailed).toHaveBeenCalledWith(true);
    expect(setLoadError).not.toHaveBeenCalled();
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
  it("no banner page sets a server refusal straight into its banner", async () => {
    const { readFileSync, readdirSync, existsSync } = await import("node:fs");
    const root = "src/app/dashboard/finance";
    const raw: string[] = [];
    for (const d of readdirSync(root)) {
      const p = `${root}/${d}/page.tsx`;
      if (!existsSync(p)) continue;
      const src = readFileSync(p, "utf8");
      if (!/useLoadFailure\(loaded, setLoadError,/.test(src)) continue;
      if (/setLoadError\(\s*(?:j|r|o|a)\.error/.test(src)) raw.push(d);
    }
    expect(raw).toEqual([]);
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
});
