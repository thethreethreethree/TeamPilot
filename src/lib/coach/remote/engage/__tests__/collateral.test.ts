import { describe, it, expect } from "vitest";
import { collateralLine, collateralLink } from "../collateral";

/** C-ENAB-43 (0596): which collateral links are kept, and the line a rep adds to an email. */
describe("collateral", () => {
  it("keeps an https link and nothing else", () => {
    expect(collateralLink(" https://files.example.com/deck.pdf ")).toBe("https://files.example.com/deck.pdf");
    expect(collateralLink("http://files.example.com/deck.pdf")).toBeNull();
    expect(collateralLink("javascript:alert(1)")).toBeNull();
    expect(collateralLink("https://files.example.com/a b.pdf")).toBeNull();
    expect(collateralLink(`https://x.example.com/${"a".repeat(2000)}`)).toBeNull();
    expect(collateralLink("")).toBeNull();
    expect(collateralLink(null)).toBeNull();
  });
  it("the email line is the name then the link; none without a safe link", () => {
    expect(collateralLine({ name: " Pricing ", linkUrl: "https://files.example.com/p.pdf" })).toBe("Pricing: https://files.example.com/p.pdf");
    expect(collateralLine({ name: "Pricing", linkUrl: "ftp://x" })).toBeNull();
  });
});
