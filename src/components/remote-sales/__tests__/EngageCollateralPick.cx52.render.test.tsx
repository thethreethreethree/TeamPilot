// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EngageCollateralPick } from "../EngageCollateralPick";
import type { Template } from "../EngageTemplates";

/**
 * Cross-exam round 52, the collateral picker on a deal. Fails on 357c2525e. (Its second finding, two presses with no
 * answer, is the round-52 NO_ANSWER line, pinned in EngageCollateralPick.tracked.render.test.tsx.)
 *  1. The route answers { url, name } with the library item's CURRENT name, which is the name 0603 stores and the /l page
 *     shows ("<company> shared “<name>”"). The picker writes the name from the list it read earlier, so after a manager
 *     renames the item the email says one name and the page it opens says another.
 *  2. Two presses with no answer: the first may well have made the link (the route stores it before answering), so the
 *     deal's panel can list it under "Collateral added to emails" while the line here says it "couldn't be made".
 */
const CO: Template = { id: "c1", kind: "collateral", name: "Pricing deck ", subject: null, body: "When to send", linkUrl: "https://files.example.com/deck.pdf", isCompany: true, mine: false, updatedAt: "x" };
const URL1 = "https://elostate.com/l/AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
type Answer = Response | "drop";
function serve(answers: Answer[]) {
  vi.stubGlobal("fetch", vi.fn(async () => {
    const a = answers.shift() ?? "drop";
    if (a === "drop") throw new TypeError("network");
    return a;
  }));
}
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const pickIt = (onAdd: (l: string) => void) => {
  render(<EngageCollateralPick templates={[CO]} onAdd={onAdd} prospectId="d1" />);
  fireEvent.change(screen.getByLabelText("Add collateral"), { target: { value: CO.id } });
};

describe("cx52: EngageCollateralPick", () => {
  it("DEFECT: the email line uses the name the link was made with (the name the /l page shows)", async () => {
    serve([json({ url: URL1, name: "Pricing deck 2027" })]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(onAdd).toHaveBeenCalled());
    expect(onAdd).toHaveBeenCalledWith(`Pricing deck 2027: ${URL1}`);
  });
});
