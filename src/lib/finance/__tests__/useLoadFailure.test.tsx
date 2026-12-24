// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { REFRESH_FAILED, useLoadFailure } from "@/lib/finance/useLoadFailure";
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

  it("reads as one sentence under a banner", () => {
    expect(`Could not load your cards${loadErrorSuffix(REFRESH_FAILED, "your cards")}.`).toBe(
      "Could not load your cards: check your connection. What is shown is from the last load and may be out of date.",
    );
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
      if (/setLoadFailed\(true\)/.test(src)) offenders.push(name);
      if (src.includes("useLoadFailure(")) users += 1;
    }
    expect(offenders).toEqual([]);
    expect(users).toBeGreaterThanOrEqual(26);
  });
});
