// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

/** The Board's deal type (0476; C-DEAL-13). Pinned: the Type column and filter appear once a deal has a type; the
 *  filter keeps only that type, or the deals with none set; with no typed deal, neither is shown. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deal = (o: Record<string, unknown>) => ({ id: "d", repId: "r", name: "Deal", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null, ...o });
const base = { stages: [], canEditStages: false, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-13" };
const stub = () => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ views: [] }))));

describe("DealBoard deal type", () => {
  it("a Type column and a filter once a deal has a type", async () => {
    stub();
    render(<DealBoard {...base} deals={[deal({ id: "a", name: "Alpha", dealType: "upsell" }), deal({ id: "b", name: "Beta", dealType: "renewal" }), deal({ id: "c", name: "Gamma" })]} />);
    expect(await screen.findByRole("columnheader", { name: "Type" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Upsell" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Deal type"), { target: { value: "renewal" } });
    expect(screen.queryByText("Alpha")).toBeNull();
    expect(screen.getByText("Beta")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Deal type"), { target: { value: "(none)" } });
    expect(screen.getByText("Gamma")).toBeTruthy();
    expect(screen.queryByText("Beta")).toBeNull();
  });
  it("no typed deal: no column, no filter", async () => {
    stub();
    render(<DealBoard {...base} deals={[deal({ id: "a", name: "Alpha" })]} />);
    expect(await screen.findByText("Alpha")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Type" })).toBeNull();
    expect(screen.queryByLabelText("Deal type")).toBeNull();
  });
  it("C-ACCT-20: Renewals this quarter keeps open renewals closing this quarter, with the warnings column; offered only once a deal has a type", async () => {
    stub();
    render(<DealBoard {...base} deals={[
      deal({ id: "a", name: "Alpha", dealType: "renewal", closeDate: "2026-12-20" }),
      deal({ id: "b", name: "Beta", dealType: "renewal", closeDate: "2027-02-10" }),
      deal({ id: "c", name: "Gamma", dealType: "upsell", closeDate: "2026-12-20" }),
    ]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Renewals this quarter" }));
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.queryByText("Beta")).toBeNull();
    expect(screen.queryByText("Gamma")).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Risk" })).toBeTruthy();
    cleanup();
    render(<DealBoard {...base} deals={[deal({ id: "a", name: "Alpha" })]} />);
    expect(await screen.findByText("Alpha")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Renewals this quarter" })).toBeNull();
  });
});

