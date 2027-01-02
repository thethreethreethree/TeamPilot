// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/** Ready-made trackers (0423, F11.7): a manager switches one on by its key; one already on offers Switch off. */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const PACK = [
  { key: "pricing", name: "Pricing talk", side: "any", phrases: ["price", "how much"], why: "Where money comes up." },
  { key: "timing", name: "Timing pushback", side: "customer", phrases: ["not right now"], why: "When the decision is pushed out." },
];
const ON = { id: "t-time", name: "Timing pushback", phrases: ["not right now"], side: "customer", active: true, kind: "keyword", builtin_key: "timing" };

const setup = (canManage = true) => {
  const calls: Array<{ method: string; body: unknown }> = [];
  vi.stubGlobal("fetch", vi.fn((_u: string, init?: { method?: string; body?: string }) => {
    if (init?.method) {
      calls.push({ method: init.method, body: JSON.parse(init.body!) });
      return json({ id: "t-new", builtinKey: "pricing" }, 201);
    }
    return json({ available: true, canManage, trackers: [ON], pack: PACK });
  }));
  render(<KeywordTrackers />);
  return calls;
};

describe("KeywordTrackers — ready-made", () => {
  it("Switch on sends only the key; the one already on is marked Ready-made and offers Switch off", async () => {
    const calls = setup();
    const box = await screen.findByLabelText("Ready-made trackers");
    const pricing = within(box).getByText("Pricing talk").closest("li")!;
    fireEvent.click(within(pricing).getByRole("button", { name: "Switch on" }));
    await waitFor(() => expect(calls).toContainEqual({ method: "POST", body: { builtinKey: "pricing" } }));
    const timing = within(box).getByText("Timing pushback").closest("li")!;
    expect(within(timing).getByRole("button", { name: "Switch off" })).toBeTruthy();
    expect(screen.getByText("Ready-made")).toBeTruthy();
  });
  it("a rep doesn't see the pack", async () => {
    setup(false);
    await screen.findAllByText("Timing pushback");
    expect(screen.queryByLabelText("Ready-made trackers")).toBeNull();
  });
});
