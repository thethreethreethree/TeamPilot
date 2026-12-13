import { describe, it, expect } from "vitest";
import { cleanBookingUrl, currentLinks, BOOKING_URL_MAX } from "../bookingLink";
import { fillTemplate } from "../flows";

describe("cleanBookingUrl (0489)", () => {
  it("keeps a trimmed https link", () => {
    expect(cleanBookingUrl("  https://calendly.com/rae/30min ")).toBe("https://calendly.com/rae/30min");
  });
  it("refuses http, other schemes, spaces, no host and over-long links", () => {
    for (const bad of ["http://calendly.com/rae", "javascript:alert(1)", "https://cal endly.com", "https://localhost/x", "calendly.com/rae", "", `https://a.com/${"x".repeat(BOOKING_URL_MAX)}`]) {
      expect(cleanBookingUrl(bad)).toBeNull();
    }
  });
});

describe("currentLinks", () => {
  it("the newest row per person wins; a clearing row removes the link", () => {
    const m = currentLinks([
      { id: 3, user_id: "a", url: null },
      { id: 1, user_id: "a", url: "https://x.com/a" },
      { id: 2, user_id: "b", url: "https://x.com/b" },
    ]);
    expect([...m]).toEqual([["b", "https://x.com/b"]]);
  });
});

describe("fillTemplate {my_booking_link}", () => {
  it("fills it, and shows the gap when there is none", () => {
    expect(fillTemplate("Book: {my_booking_link}", { myBookingLink: "https://x.com/r" })).toBe("Book: https://x.com/r");
    expect(fillTemplate("Book: {my_booking_link}", {})).toBe("Book: [my_booking_link]");
  });
});
