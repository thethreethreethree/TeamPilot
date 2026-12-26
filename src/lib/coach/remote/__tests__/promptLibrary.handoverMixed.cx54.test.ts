import { describe, it, expect } from "vitest";
import { PROMPT_LIBRARY } from "@/lib/coach/remote/promptLibrary";

/**
 * cx54 F2: "Handover brief for customer success" is in the "calls" scope, which AskCalls shows on Search results
 * (search/page.tsx "Ask about these calls") and Library folders (library/page.tsx) — up to 10 calls that can belong to
 * different customers. The prompt says "this customer" and asks for one story, so on those surfaces it invites one
 * brief that merges several customers. This fails today: the text never says what to do when the calls span more than
 * one customer.
 */
describe("handover brief over calls from several customers (cx54)", () => {
  it("says what to do when the calls are with more than one customer", () => {
    const h = PROMPT_LIBRARY.calls.find((p) => p.id === "s-handover")!;
    expect(h.text).toMatch(/more than one (customer|account|company)/i);
  });
});
