import { describe, it, expect } from "vitest";
import { metadata } from "../layout";

/**
 * A collateral link is never indexed or followed (sweep 2026-12-26): the layout's metadata replaces the root layout's
 * "index, follow", where a <meta name="robots"> in the page used to sit beside it as a second, conflicting tag.
 */
describe("/l layout metadata", () => {
  it("says noindex, nofollow and no canonical", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.alternates).toEqual({ canonical: null });
  });
});
