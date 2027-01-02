// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/** Question trackers (0426, Gong F11.2): write a question, see a warning when a live tracker looks the same, still save. */
vi.mock("../TrackerAdoption", () => ({ TrackerAdoption: () => null }));
vi.mock("../AdoptionBoard", () => ({ AdoptionBoard: () => null }));
vi.mock("../SalesPlays", () => ({ SalesPlays: () => null }));
import { KeywordTrackers } from "../KeywordTrackers";

const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const LIST = {
  available: true,
  canManage: true,
  trackers: [
    { id: "t1", name: "Locked in", phrases: ["We're locked into a contract until June"], side: "customer", active: true, kind: "smart" },
    { id: "t2", name: "Rival", phrases: ["Did they mention another provider?"], side: "customer", active: true, kind: "smart", mode: "question" },
  ],
};

describe("KeywordTrackers — question", () => {
  it("a question tracker shows as Question; writing a similar one warns, and saving sends one question", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return json({ id: "t9", backfilling: 4 }, 201);
      }
      return json(LIST);
    }));
    render(<KeywordTrackers />);
    expect(await screen.findByText("Question")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /A question/ }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Competitors"), { target: { value: "Contract lock-in" } });
    fireEvent.change(screen.getByLabelText(/The question/), { target: { value: "Did the customer say they're\nlocked into a contract?" } });
    expect(screen.getByText(/This looks like “Locked in”, already on/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add tracker" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Reading your last 4 calls/));
    expect(posts).toEqual([{ name: "Contract lock-in", phrases: ["Did the customer say they're locked into a contract?"], side: "any", kind: "smart", mode: "question", startsOn: null, endsOn: null, channels: null }]);
  });
  it("a question too short is stopped on the screen", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json(LIST)));
    render(<KeywordTrackers />);
    fireEvent.click(await screen.findByRole("radio", { name: /A question/ }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Competitors"), { target: { value: "Q" } });
    fireEvent.change(screen.getByLabelText(/The question/), { target: { value: "Price?" } });
    fireEvent.click(screen.getByRole("button", { name: "Add tracker" }));
    expect(await screen.findByText("Write the question in 10 to 200 characters.")).toBeTruthy();
  });
});
