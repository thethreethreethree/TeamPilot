// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Switch off a message that is in a sales play (C-AI-48, 2027-01-02): the first press reads the plays, and a message in
 * one that is on or starting soon is named with "Switch off anyway"; a failed read never reads as "in no play".
 */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../TrackerReview", () => ({ TrackerReview: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = { id: "t-price", name: "Pricing", phrases: ["price"], side: "any", active: true, kind: "keyword" };
const PACK = [{ key: "timing", name: "Timing pushback", side: "customer", phrases: ["not right now"], why: "When the decision is pushed out." }];
const PACK_ON = { id: "t-time", name: "Timing pushback", phrases: ["not right now"], side: "customer", active: true, kind: "keyword", builtin_key: "timing" };

type Plays = () => Promise<unknown>;
const setup = (plays: Plays) => {
  const patches: unknown[] = [];
  const playReads = { n: 0 };
  vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "PATCH") {
      patches.push(JSON.parse(init.body!));
      return json({ ok: true });
    }
    if (u === "/api/coach/remote/plays") {
      playReads.n++;
      return plays();
    }
    return json({ available: true, canManage: true, trackers: [T, PACK_ON], pack: PACK });
  }));
  render(<KeywordTrackers />);
  return { patches, playReads };
};
const row = async () => (await screen.findByText("Pricing")).closest("li")!;

describe("KeywordTrackers — switching off a message in a sales play", () => {
  it("in no play that is on or upcoming: one press switches it off (an ended play doesn't count)", async () => {
    const { patches } = setup(() => json({ available: true, plays: [{ name: "Old push", status: "ended", trackerIds: ["t-price"] }] }));
    fireEvent.click(within(await row()).getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(patches).toEqual([{ id: "t-price" }]));
    expect(screen.queryByText(/is a message in/)).toBeNull();
  });

  it("in a running play: names it and sends nothing until Switch off anyway", async () => {
    const { patches } = setup(() => json({ available: true, plays: [{ name: "Q1 value push", status: "on", trackerIds: ["t-price", "t-x"] }, { name: "Other", status: "on", trackerIds: ["t-x"] }] }));
    fireEvent.click(within(await row()).getByRole("button", { name: "Switch off" }));
    const line = await screen.findByText(/is a message in the sales play “Q1 value push”/);
    expect(line.textContent).toContain("Calls made before now still count");
    expect(line.textContent).not.toContain("Other");
    expect(patches).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Switch off anyway" }));
    await waitFor(() => expect(patches).toEqual([{ id: "t-price" }]));
  });

  it("an upcoming play counts too, and Keep it on sends nothing", async () => {
    const { patches } = setup(() => json({ available: true, plays: [{ name: "Next month", status: "upcoming", trackerIds: ["t-price"] }] }));
    fireEvent.click(within(await row()).getByRole("button", { name: "Switch off" }));
    await screen.findByText(/“Next month”/);
    fireEvent.click(screen.getByRole("button", { name: "Keep it on" }));
    expect(screen.queryByText(/“Next month”/)).toBeNull();
    expect(patches).toEqual([]);
  });

  it("a failed plays read says it couldn't check, never switches it off on its own, and Check again reads again", async () => {
    let fail = true;
    const { patches, playReads } = setup(() => (fail ? json({ error: "x" }, 500) : json({ available: true, plays: [] })));
    fireEvent.click(within(await row()).getByRole("button", { name: "Switch off" }));
    await screen.findByText(/Couldn't check whether “Pricing” is in a running sales play/);
    expect(patches).toEqual([]);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(patches).toEqual([{ id: "t-price" }]));
    expect(playReads.n).toBe(2);
  });

  it("a dropped connection on the plays read holds the same way", async () => {
    const { patches } = setup(() => Promise.reject(new Error("offline")));
    fireEvent.click(within(await row()).getByRole("button", { name: "Switch off" }));
    await screen.findByText(/Couldn't check whether/);
    expect(patches).toEqual([]);
  });

  it("plays not switched on for the company: one press switches it off", async () => {
    const { patches } = setup(() => json({ available: false, plays: [] }));
    fireEvent.click(within(await row()).getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(patches).toEqual([{ id: "t-price" }]));
  });

  it("a ready-made tracker in a running play asks the same way", async () => {
    const { patches } = setup(() => json({ available: true, plays: [{ name: "Timing play", status: "on", trackerIds: ["t-time"] }] }));
    const box = await screen.findByLabelText("Ready-made trackers");
    const li = within(box).getByText("Timing pushback").closest("li")!;
    fireEvent.click(within(li).getByRole("button", { name: "Switch off" }));
    await within(li).findByText(/“Timing play”/);
    // Shown once, where it was pressed, though the tracker is in the list too.
    expect(screen.getAllByText(/“Timing play”/)).toHaveLength(1);
    expect(patches).toEqual([]);
  });
});
