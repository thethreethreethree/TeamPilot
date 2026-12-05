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
  // Review 2026-11-29: what must go, and the ordinary sales talk that must stay.
  it("review: whole details go, not part of them", () => {
    expect(r("march fourth, two thousand and twenty four")).toBe("[date removed]");
    expect(r("I'm a nurse practitioner")).toBe("I'm a [profession removed]");
    expect(r("I'm a retired nurse")).toBe("I'm a [profession removed]");
    expect(r("it's j doe 99 at gmail dot com")).toBe("it's j [email removed]");
    expect(r("my email is jane at acme dot io")).toBe("my email is [email removed]");
    expect(r("member id is 9876")).toBe("[ID removed]");
    expect(r("suite 200 on the left")).toBe("[address removed] on the left");
  });
  it("review: ordinary sales talk stays", () => {
    for (const s of [
      "our suite of products is wide",
      "the unit price drops",
      "visit us at att dot com",
      "we have a plan at verizon dot com",
      "you get 2 lines road ready",
      "500 dollars a month way better",
      "the 1000mbps plan is fast",
      "we're open 10am-12pm",
      "a 2 year old router",
      "he's a driver of growth",
      "model SM-G991U",
    ]) expect(r(s)).toBe(s);
  });
  it("a rep's own job stays; the customer's goes", () => {
    expect(r("I'm a manager here", { speaker: "agent" })).toBe("I'm a manager here");
    expect(r("I'm a manager here", { speaker: "customer" })).toBe("I'm a [profession removed] here");
  });
  it("a long line is fast (no runaway matching)", () => {
    const t0 = Date.now();
    r("a-".repeat(8000) + " " + "word ".repeat(2000) + "jane at gmail dot com");
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it("a very long line stays linear: 200k characters well under the limit (the old email pattern took seconds here)", () => {
    const t0 = Date.now();
    r("a-".repeat(64000) + " " + "word ".repeat(16000) + "jane at gmail dot com");
    expect(Date.now() - t0).toBeLessThan(500);
  });
  it("typed emails are still removed wherever they sit", () => {
    expect(r("write to jane.doe+fiber@mail.example.com today")).toBe("write to [email removed] today");
    expect(r("(jane@x.com)")).toBe("([email removed])");
    expect(r("re-jane_99@x.co.uk.")).toBe("[email removed].");
  });
});
