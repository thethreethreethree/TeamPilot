import { describe, it, expect } from "vitest";
import { objectionSplit } from "../objectionSplit";

/** The Objections tab's cards (2026-12-13 revision): struggle under 60%, handle well from 80%, raised twice or more. */
const t = (type: string, raised: number, handled: number) => ({ type, label: type, raised, handled, rate: raised ? handled / raised : null });

describe("objectionSplit", () => {
  it("weakest first in struggle, strongest first in well; the middle is in neither", () => {
    const { struggle, well } = objectionSplit([t("price", 5, 1), t("timing", 4, 2), t("trust", 5, 5), t("spouse", 4, 3), t("contract", 5, 4)]);
    expect(struggle.map((x) => x.type)).toEqual(["price", "timing"]);
    expect(well.map((x) => x.type)).toEqual(["trust", "contract"]);
  });
  it("one lucky or unlucky call does not count; a type with no rate does not count", () => {
    const { struggle, well } = objectionSplit([t("once-missed", 1, 0), t("once-handled", 1, 1), { type: "x", label: "x", raised: 3, handled: 0, rate: null }]);
    expect(struggle).toEqual([]);
    expect(well).toEqual([]);
  });
  it("at most three each; ties go to the one raised more", () => {
    const { struggle } = objectionSplit([t("a", 2, 0), t("b", 6, 0), t("c", 3, 0), t("d", 4, 0)]);
    expect(struggle.map((x) => x.type)).toEqual(["b", "d", "c"]);
  });
});
