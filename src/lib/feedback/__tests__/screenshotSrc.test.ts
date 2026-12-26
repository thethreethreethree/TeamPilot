import { describe, it, expect } from "vitest";
import { screenshotSrc } from "../screenshotSrc";

/** A report's screenshot reaches an <img> only as an inline image (cross-exam round 50). */
describe("screenshotSrc", () => {
  it("allowed: the inline images the capture makes", () => {
    for (const v of ["data:image/jpeg;base64,/9j/AAAA", "data:image/png;base64,iVBORw0KGgo=", "data:image/webp;base64,UklGRg==", "data:image/gif;base64,R0lGOD=="]) {
      expect(screenshotSrc({ screenshot_data_url: v })).toBe(v);
    }
  });
  it("refused: a link, an svg, a script, anything not a string, or nothing", () => {
    for (const v of ["https://attacker.example/pixel.png", "/api/team/passwords", "data:image/svg+xml;base64,PHN2Zz4=", "javascript:alert(1)", "data:text/html;base64,PGI+", "data:image/png;base64,AA AA", 42, null]) {
      expect(screenshotSrc({ screenshot_data_url: v })).toBeNull();
    }
    expect(screenshotSrc(null)).toBeNull();
    expect(screenshotSrc({})).toBeNull();
  });
});
