import { describe, it, expect } from "vitest";
import { redactHealthDetails as r } from "../redactHealth";

/** Health-detail redaction (0404; F33.4): each rule removes what it names, and leaves ordinary talk alone. */
describe("health-detail redaction", () => {
  it("dates: numeric, written, spoken", () => {
    expect(r("born 3/4/1985")).toBe("born [date removed]");
    expect(r("on 1985-03-04")).toBe("on [date removed]");
    expect(r("my birthday is March 3rd, 1985")).toBe("my birthday is [date removed]");
    expect(r("the 3rd of March 1985 it was")).toBe("[date removed] it was");
    expect(r("born March third nineteen eighty five")).toBe("born [date removed]");
    expect(r("since June 2019")).toBe("since [date removed]");
  });
  it("ages", () => {
    expect(r("he's 45 years old")).toBe("he's [age removed]");
    expect(r("a forty-two year old man")).toBe("a [age removed] man");
    expect(r("aged 67 now")).toBe("[age removed] now");
  });
  it("addresses, ZIPs, IDs", () => {
    expect(r("I live at 12 Oak Street near the park")).toBe("I live at [address removed] near the park");
    expect(r("apartment 4B")).toBe("[address removed]");
    expect(r("zip code is 90210")).toBe("[ZIP removed]");
    expect(r("my member number is 4471 2209")).toBe("my [ID removed]");
    expect(r("the code AB12345 on the card")).toBe("the code [ID removed] on the card");
  });
  it("emails and links, typed and spoken", () => {
    expect(r("write to jane.doe@example.com today")).toBe("write to [email removed] today");
    expect(r("it's jane dot doe at gmail dot com")).toBe("it's [email removed]");
    expect(r("see https://example.com/x")).toBe("see [link removed]");
  });
  it("a profession named about a person; the sentence stays", () => {
    expect(r("I'm a nurse at the clinic")).toBe("I'm a [profession removed] at the clinic");
    expect(r("my wife is a teacher")).toBe("my wife is a [profession removed]");
  });
  it("ordinary talk is left alone", () => {
    for (const s of [
      "I'm a little late, sorry",
      "we have 3 bedrooms and 2 baths",
      "call me next Tuesday at 3",
      "the plan is $49 a month",
      "may I ask who's calling",
      "we got 4G coverage",
      "it's 2026 and prices went up",
      "I'm a big fan of the product",
    ]) expect(r(s)).toBe(s);
  });
});
