// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EngageCollateralPick, NOT_SET_UP, NO_ANSWER, PERSONAL, TRACKED, UNTRACKED } from "../EngageCollateralPick";
import type { Template } from "../EngageTemplates";

/**
 * C-DEAL-69 (0603): the collateral picker on a deal's email step. Pinned: company collateral is added as the tracked
 * link the server made; a press with no answer is sent once more with the SAME key (so it can't make two links); if
 * none can be made the plain link is added and the line says its opens aren't counted; an item changed or removed since
 * the list was read adds nothing; personal collateral, or no deal, adds the plain link without asking the server; the
 * picker is off while a link is being made.
 */
const CO: Template = { id: "c1", kind: "collateral", name: "Pricing deck ", subject: null, body: "When to send", linkUrl: "https://files.example.com/deck.pdf", isCompany: true, mine: false, updatedAt: "x" };
const URL1 = "https://elostate.com/l/AbCdEfGhIjKlMnOpQrStUvWxYz012-_9";
type Answer = Response | "drop";
function serve(answers: Answer[]) {
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const a = answers.shift() ?? "drop";
    if (a === "drop") throw new TypeError("network");
    return a;
  }));
  return bodies;
}
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const pickIt = (onAdd: (l: string) => void, t: Template = CO, prospectId: string | null = "d1") => {
  render(<EngageCollateralPick templates={[t]} onAdd={onAdd} prospectId={prospectId ?? undefined} />);
  fireEvent.change(screen.getByLabelText("Add collateral"), { target: { value: t.id } });
};

describe("EngageCollateralPick on a deal", () => {
  it("adds the tracked link the server made, and says so", async () => {
    serve([json({ url: URL1, name: "Pricing deck" })]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    expect((screen.getByLabelText("Add collateral") as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText("Adding…")).toBeTruthy();
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(`Pricing deck: ${URL1}`));
    expect(screen.getByRole("status").textContent).toBe(TRACKED);
    expect((screen.getByLabelText("Add collateral") as HTMLSelectElement).disabled).toBe(false);
  });

  it("a press with no answer is sent once more with the same key, and its link is used", async () => {
    const bodies = serve(["drop", json({ url: URL1, name: "Pricing deck", already: true })]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(`Pricing deck: ${URL1}`));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.key).toBe(bodies[0]!.key);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("no tracked link at all: the plain link goes in, and the line says its opens aren't counted", async () => {
    for (const answers of [[json({ error: "Couldn't make a tracked link just now.", untracked: true }, 500)]] as Answer[][]) {
      const sent = answers.length;
      const bodies = serve(answers);
      const onAdd = vi.fn();
      pickIt(onAdd);
      await waitFor(() => expect(onAdd).toHaveBeenCalledWith("Pricing deck: https://files.example.com/deck.pdf"));
      expect(screen.getByRole("alert").textContent).toBe(UNTRACKED);
      expect(bodies.length).toBe(sent);
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("no answer twice: nothing is added, and picking it again sends the same key, so a link the server made is used, not a second (review round 52)", async () => {
    const bodies = serve(["drop", "drop", json({ url: URL1, name: "Pricing deck", already: true }), json({ url: URL1.replace("9", "8"), name: "Pricing deck" })]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(NO_ANSWER));
    expect(onAdd).not.toHaveBeenCalled();
    expect(bodies).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Add collateral"), { target: { value: CO.id } });
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(`Pricing deck: ${URL1}`));
    expect(bodies).toHaveLength(3);
    expect(bodies[2]!.key).toBe(bodies[0]!.key);
    // Once that pick got its link, the kept key is let go: the next pick is a new link, not the same one again.
    fireEvent.change(screen.getByLabelText("Add collateral"), { target: { value: CO.id } });
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(2));
    expect(bodies[3]!.key).not.toBe(bodies[0]!.key);
  });

  it("a key is reused only after no answer: a pick that got its link starts the next pick with a new key", async () => {
    const bodies = serve([json({ url: URL1, name: "Pricing deck" }), json({ url: URL1.replace("9", "8"), name: "Pricing deck" })]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Add collateral"), { target: { value: CO.id } });
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(2));
    expect(bodies[1]!.key).not.toBe(bodies[0]!.key);
  });

  it("tracking not set up on this account (the route's 503): the plain link goes in and the line does not promise a retry helps (review round 51)", async () => {
    serve([json({ error: "Open tracking isn't set up on this account yet.", untracked: true }, 503)]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith("Pricing deck: https://files.example.com/deck.pdf"));
    expect(screen.getByRole("alert").textContent).toBe(NOT_SET_UP);
    expect(NOT_SET_UP).not.toMatch(/just now/);
  });

  it("an item changed or removed since the list was read adds nothing and says why", async () => {
    serve([json({ error: "That collateral is no longer in the library.", gone: true }, 404)]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("That collateral is no longer in the library."));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("the server answering personal adds the plain link with the personal line", async () => {
    serve([json({ error: "Opens are counted only for the company's collateral.", personal: true }, 400)]);
    const onAdd = vi.fn();
    pickIt(onAdd);
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith("Pricing deck: https://files.example.com/deck.pdf"));
    expect(screen.getByRole("status").textContent).toBe(PERSONAL);
  });

  it("personal collateral, or no deal, adds the plain link without asking the server", () => {
    const bodies = serve([]);
    const onAdd = vi.fn();
    pickIt(onAdd, { ...CO, isCompany: false, mine: true });
    expect(onAdd).toHaveBeenCalledWith("Pricing deck: https://files.example.com/deck.pdf");
    expect(screen.getByRole("status").textContent).toBe(PERSONAL);
    cleanup();
    const onAdd2 = vi.fn();
    pickIt(onAdd2, CO, null);
    expect(onAdd2).toHaveBeenCalledWith("Pricing deck: https://files.example.com/deck.pdf");
    expect(screen.queryByRole("status")).toBeNull();
    expect(bodies).toEqual([]);
  });

  it("closed before the answer came: nothing is added to an email no longer on screen", async () => {
    let release: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res) => { release = res; })));
    const onAdd = vi.fn();
    pickIt(onAdd);
    cleanup();
    release(json({ url: URL1 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(onAdd).not.toHaveBeenCalled();
  });
});
