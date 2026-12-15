// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import { useLatestOnly } from "../useLatestOnly";

/** Only the newest load may write its answer; an older one that lands later is dropped. */
describe("useLatestOnly", () => {
  it("a newer begin makes the older load stale; the newest stays current", () => {
    const { result } = renderHook(() => useLatestOnly());
    const first = result.current();
    expect(first()).toBe(true);
    const second = result.current();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });
  it("keeps the same begin function across renders, so it is safe in a dependency list", () => {
    const { result, rerender } = renderHook(() => useLatestOnly());
    const before = result.current;
    rerender();
    expect(result.current).toBe(before);
  });
});
