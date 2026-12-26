// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { EngageDealAsk } from "../EngageDealAsk";

/** C-ENG-47: Ask Coach about a step's deal inside Engage — its calls read when opened, asked with the deal's record. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const PID = "11111111-1111-4111-8111-111111111111";

describe("EngageDealAsk", () => {
  it("reads the deal's calls, then asks them with the deal's record", async () => {
    const asks: Array<{ sessionIds: string[]; prospectId?: string; question: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u) === `/api/coach/remote/prospects/${PID}`) return new Response(JSON.stringify({ calls: [{ id: "c2", label: "Demo", startedAt: "2026-12-10T15:00:00Z" }, { id: "c1", label: null, startedAt: "2026-12-01T15:00:00Z" }] }));
      if (String(u).startsWith("/api/coach/remote/on-demand-agents")) return new Response(JSON.stringify({ agents: [] }));
      asks.push(JSON.parse(String(init!.body)));
      return new Response(JSON.stringify({ answer: "Send the pricing.", citations: [] }));
    }));
    render(<EngageDealAsk prospectId={PID} dealName="Acme renewal" />);
    expect(screen.getByText(/Reading the deal/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "What did we promise to do?" }));
    expect(await screen.findByText(/Send the pricing/)).toBeTruthy();
    expect(asks[0]).toMatchObject({ sessionIds: ["c2", "c1"], prospectId: PID, question: "What did we promise to do?" });
    expect(screen.getByText(/Ask about Acme renewal/)).toBeTruthy();
  });
  it("a deal with no calls is asked about from its record (C-AI-36, 2026-12-26); a failed read says so and links the deal", async () => {
    const asks: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      if (String(u) === `/api/coach/remote/prospects/${PID}`) return new Response(JSON.stringify({ calls: [] }));
      asks.push(JSON.parse(String(init!.body)));
      return new Response(JSON.stringify({ answer: "At Demo since Dec 4.", chatId: null, citations: [], recordOnly: true }));
    }));
    render(<EngageDealAsk prospectId={PID} dealName="Acme" />);
    expect(await screen.findByText(/No calls on Acme yet, so this reads the deal's record only/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "What is still to do on this deal?" }));
    expect(await screen.findByText("At Demo since Dec 4.")).toBeTruthy();
    expect(asks).toEqual([{ question: "What is still to do on this deal?", prospectId: PID }]);
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    render(<EngageDealAsk prospectId={PID} dealName="Acme" />);
    expect(await screen.findByText(/Couldn.t read this deal.s calls/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Acme" }).getAttribute("href")).toBe(`/dashboard/remote-sales/pipeline?p=${PID}`);
  });
});
