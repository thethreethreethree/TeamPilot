// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { DealDrivers } from "../DealDrivers";

/** A day whose warnings could not be read offers a Try again that reads that day again (sweep 2026-12-26). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deals = [{ id: "d", repId: "a", name: "D", status: "open" as const, amount: 100, nextCallDate: null, lastCallAt: "2026-11-25T10:00:00Z", createdAt: "2026-11-01T00:00:00Z", nextTodo: null }];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const recorded = () => new Response(JSON.stringify({ day: "2026-08-29", recorded: true, rows: [{ rep_id: "a", reasons: ["ghosted"] }, { rep_id: "a", reasons: [] }] }));

describe("DealDrivers, a day that could not be read", () => {
  it("says so with Try again, which reads that day again and shows it", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (!String(u).includes("/deal-drivers")) return new Response("{}");
      return ++reads === 1 ? new Response("{}", { status: 500 }) : recorded();
    }));
    render(<DealDrivers deals={deals} nameOf={() => "Sam"} today="2026-11-27" />);
    fireEvent.click(screen.getByRole("button", { name: "90 days ago" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load the warnings recorded that day.");
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(reads).toBe(2);
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a second failure says it still did not load", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).includes("/deal-drivers") ? new Response("{}", { status: 500 }) : new Response("{}"))));
    render(<DealDrivers deals={deals} nameOf={() => "Sam"} today="2026-11-27" />);
    fireEvent.click(screen.getByRole("button", { name: "30 days ago" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
  });

  it("a read for a day no longer chosen never replaces what is shown", async () => {
    let release!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (!String(u).includes("/deal-drivers")) return Promise.resolve(new Response("{}"));
      return String(u).includes("daysAgo=30") ? new Promise<Response>((r) => { release = r; }) : Promise.resolve(recorded());
    }));
    render(<DealDrivers deals={deals} nameOf={() => "Sam"} today="2026-11-27" />);
    fireEvent.click(screen.getByRole("button", { name: "30 days ago" }));
    fireEvent.click(screen.getByRole("button", { name: "90 days ago" }));
    await settle();
    expect(screen.getByText("50%")).toBeTruthy();
    release(new Response("{}", { status: 500 }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("50%")).toBeTruthy();
  });
});
