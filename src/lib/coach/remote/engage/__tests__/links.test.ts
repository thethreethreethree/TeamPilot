import { describe, it, expect } from "vitest";
import { droppedLinks, linksIn, newLinks } from "@/lib/text/links";
import { parseRephrase } from "../rephrase";
import { draftWithLinks } from "../draft";

describe("linksIn", () => {
  it("finds http and https links, without trailing sentence punctuation", () => {
    expect(linksIn("Book at https://cal.example.com/rae. Or http://x.io/a?b=1, thanks!")).toEqual(["https://cal.example.com/rae", "http://x.io/a?b=1"]);
    expect(linksIn("No links, just [my_booking_link].")).toEqual([]);
  });
  it("new and dropped are exact, character for character", () => {
    expect(newLinks("go https://cal.example.com/rae-cole", "go https://cal.example.com/rae")).toEqual(["https://cal.example.com/rae-cole"]);
    expect(droppedLinks("go", "go https://cal.example.com/rae and https://cal.example.com/rae")).toEqual(["https://cal.example.com/rae"]);
    expect(newLinks("same https://a.io/x.", "same https://a.io/x")).toEqual([]);
  });
});

describe("the tone rewrite keeps links exactly (parseRephrase)", () => {
  const original = "Hi Dana, here is a time to talk: https://cal.example.com/rae - let me know if it works for you.";
  it("allowed: the same link, reworded around it", () => {
    expect(parseRephrase("Dana, pick a time here: https://cal.example.com/rae", original)).toBe("Dana, pick a time here: https://cal.example.com/rae");
  });
  it("refused: a changed, added or dropped link", () => {
    expect(parseRephrase("Dana, pick a time: https://cal.example.com/rae-cole", original)).toBeNull();
    expect(parseRephrase("Dana, pick a time: https://cal.example.com/rae or https://zoom.us/j/1", original)).toBeNull();
    expect(parseRephrase("Dana, let me know a time that works.", original)).toBeNull();
  });
});

describe("the step draft keeps the template's links (draftWithLinks)", () => {
  const template = "Pick a time: https://cal.example.com/rae";
  it("kept as is when the draft has it; put back when dropped", () => {
    expect(draftWithLinks("Hi Dana, book here https://cal.example.com/rae", template)).toBe("Hi Dana, book here https://cal.example.com/rae");
    expect(draftWithLinks("Hi Dana, talk soon?", template)).toBe("Hi Dana, talk soon?\n\nhttps://cal.example.com/rae");
  });
  it("refused when the draft brings a link the template doesn't hold", () => {
    expect(draftWithLinks("Book: https://calendly.com/someone", template)).toBeNull();
    expect(draftWithLinks("Book: https://calendly.com/someone", "No link here")).toBeNull();
  });
});
