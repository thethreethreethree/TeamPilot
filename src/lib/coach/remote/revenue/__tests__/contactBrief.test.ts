import { describe, it, expect } from "vitest";
import { contactBriefMessage } from "../contactBrief";

describe("contactBriefMessage", () => {
  it("names the person, with their title when there is one", () => {
    expect(contactBriefMessage({ name: "Dana", title: "CFO" }, "C1…")).toBe("The person: Dana, CFO\n\nCalls:\nC1…");
    expect(contactBriefMessage({ name: " Dana ", title: null }, "x")).toMatch(/^The person: Dana\n/);
    expect(contactBriefMessage({ name: null, title: "  " }, "x")).toMatch(/^The person: this contact\n/);
  });
});
