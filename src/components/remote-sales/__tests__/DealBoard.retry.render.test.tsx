// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import { DealBoard, PlaybookPicker } from "../DealBoard";

/**
 * 2026-12-24 sweep: the board's failure lines (saved views, AI fields, activity, trackers heard), the stages editor's
 * tracker line and the playbook line had nothing to press. Each now has Try again, which reads once more; the playbook
 * no longer says Loading… under a failed read, and a retry overtaken by a change of pipeline puts nothing back up.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ok = (body: unknown) => new Response(JSON.stringify(body));
const bad = () => new Response(JSON.stringify({ error: "x" }), { status: 500 });
const deal = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
const props = { deals: [deal], stages: [], canEditStages: false, onStagesSaved: () => {}, onOpen: () => {}, repName: null, today: "2026-12-24" };
const lineOf = async (re: RegExp) => (await screen.findByText(re)).closest('[role="alert"]') as HTMLElement;
const weeks = Array.from({ length: 8 }, () => ({ calls: 0, emails: 0, meetings: 0 }));

describe("DealBoard failure lines offer Try again", () => {
  it("each board line reads again and goes when the read lands", async () => {
    const down = new Set(["deal-views", "ai-fields", "activity", "mentions"]);
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      const key = [...down].find((k) => url.includes(k));
      if (key) return bad();
      if (url.includes("deal-views")) return ok({ views: [{ name: "Big deals", filters: {} }] });
      if (url.includes("ai-fields")) return ok({ fields: [], cells: {} });
      if (url.includes("activity")) return ok({ activity: { a: weeks } });
      if (url.includes("mentions")) return ok({ heard: {}, names: {} });
      return ok({});
    }));
    render(<DealBoard {...props} />);
    const cases: Array<[RegExp, string]> = [
      [/Couldn.t load your saved views/, "deal-views"],
      [/Couldn.t load the AI fields/, "ai-fields"],
      [/Couldn.t load the deals. activity/, "activity"],
      [/Couldn.t load which trackers were heard/, "mentions"],
    ];
    for (const [re, key] of cases) {
      const line = await lineOf(re);
      down.delete(key);
      fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
      await vi.waitFor(() => expect(screen.queryByText(re)).toBeNull());
    }
    expect(await screen.findByRole("columnheader", { name: "Activity" })).toBeTruthy();
    expect(screen.getByText("Big deals")).toBeTruthy();
  });

  it("a retry of the activity overtaken by a change of pipeline puts no failure back up", async () => {
    let release: (r: Response) => void = () => {};
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes("/prospects/activity")) {
        calls += 1;
        if (calls === 1) return bad();
        if (calls === 2) return new Promise<Response>((res) => { release = res; });
        return ok({ activity: { a: weeks } });
      }
      return ok({ views: [], fields: [], cells: {}, heard: {}, names: {} });
    }));
    const view = render(<DealBoard {...props} />);
    const line = await lineOf(/Couldn.t load the deals. activity/);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    view.rerender(<DealBoard {...props} whose="r2" />);
    expect(await screen.findByRole("columnheader", { name: "Activity" })).toBeTruthy();
    await act(async () => { release(bad()); });
    expect(screen.queryByText(/Couldn.t load the deals. activity/)).toBeNull();
  });

  // Cross-exam round 9: an earlier pipeline's answer landing after the newer pipeline's must change nothing, whether it
  // is a success arriving after the newer read failed, or a failure arriving after the newer read landed.
  it.each([
    ["activity", "/prospects/activity", /Couldn.t load the deals. activity/, { activity: { a: weeks } }],
    ["trackers heard", "/prospects/mentions", /Couldn.t load which trackers were heard/, { heard: {}, names: {} }],
  ])("%s: the earlier pipeline's late answer never overrides the newer one", async (_name, path, re, body) => {
    const held: Array<(r: Response) => void> = [];
    let calls = 0;
    let newer: "fail" | "land" = "fail";
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes(path)) {
        calls += 1;
        if (calls === 1) return new Promise<Response>((res) => held.push(res));
        return newer === "fail" ? bad() : ok(body);
      }
      return ok({ views: [], fields: [], cells: {}, heard: {}, names: {}, activity: {} });
    }));
    // A success from the earlier pipeline after the newer read failed: the failure stays.
    const view = render(<DealBoard {...props} />);
    view.rerender(<DealBoard {...props} whose="r2" />);
    await lineOf(re);
    // A macrotask, so the late answer's whole chain (json included) has run before looking.
    await act(async () => { held[0]!(ok(body)); await new Promise((r) => setTimeout(r, 0)); });
    view.rerender(<DealBoard {...props} whose="r2" today="2026-12-25" />);
    expect(screen.getByText(re)).toBeTruthy();
    cleanup();
    // A failure from the earlier pipeline after the newer read landed: no failure goes up.
    calls = 0;
    newer = "land";
    const again = render(<DealBoard {...props} />);
    again.rerender(<DealBoard {...props} whose="r2" />);
    await vi.waitFor(() => expect(calls).toBe(2));
    // Let the newer read finish (its json takes turns) before the earlier one fails.
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    await act(async () => { held[1]!(bad()); await new Promise((r) => setTimeout(r, 0)); });
    // One more render, so whatever the late answer set is drawn before looking.
    again.rerender(<DealBoard {...props} whose="r2" today="2026-12-25" />);
    expect(screen.queryByText(re)).toBeNull();
  });

  it("a newer pipeline whose read fails shows the board without the earlier pipeline's activity or trackers (cross-exam round 9)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      const other = url.includes("repId=r2");
      if (url.includes("/prospects/activity")) return other ? bad() : ok({ activity: { a: weeks } });
      if (url.includes("/prospects/mentions")) return other ? bad() : ok({ heard: { a: ["t1"] }, names: { t1: "Budget" } });
      return ok({ views: [], fields: [], cells: {} });
    }));
    const view = render(<DealBoard {...props} />);
    expect(await screen.findByRole("columnheader", { name: "Activity" })).toBeTruthy();
    expect(await screen.findByRole("columnheader", { name: "Trackers" })).toBeTruthy();
    view.rerender(<DealBoard {...props} whose="r2" />);
    await lineOf(/Couldn.t load the deals. activity/);
    await lineOf(/Couldn.t load which trackers were heard/);
    expect(screen.queryByRole("columnheader", { name: "Activity" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Trackers" })).toBeNull();
  });

  // Cross-exam round 9: with no trackers or AI values read, a filter on them matched no deal and the board went empty
  // while its line said the board was shown without them. The filter is now held but not applied, and says so.
  it("a tracker filter is not applied while the trackers failed to load, and says so", async () => {
    const beta = { ...deal, id: "b", name: "Beta" };
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes("/prospects/mentions")) return url.includes("repId=r2") ? bad() : ok({ heard: { a: ["t1"] }, names: { t1: "Budget" } });
      return ok({ views: [], fields: [], cells: {} });
    }));
    const view = render(<DealBoard {...props} deals={[deal, beta]} />);
    await screen.findByRole("option", { name: "Heard: Budget" });
    fireEvent.change(screen.getByRole("combobox", { name: "Tracker heard" }), { target: { value: "t1" } });
    await vi.waitFor(() => expect(screen.queryByText("Beta")).toBeNull());
    expect(screen.getByText("Alpha")).toBeTruthy();
    view.rerender(<DealBoard {...props} deals={[deal, beta]} whose="r2" />);
    await lineOf(/Couldn.t load which trackers were heard/);
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByRole("option", { name: "(not applied: the trackers did not load)" })).toBeTruthy();
  });

  it("an AI-field filter from a saved view is not applied while the AI fields failed to load, and can still be cleared", async () => {
    const beta = { ...deal, id: "b", name: "Beta" };
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes("ai-fields")) return bad();
      if (url.includes("deal-views")) return ok({ views: [{ name: "Has budget", filters: { status: "open", aiField: { id: "f1", value: "(set)" } } }] });
      return ok({ heard: {}, names: {} });
    }));
    render(<DealBoard {...props} deals={[deal, beta]} />);
    await lineOf(/Couldn.t load the AI fields/);
    fireEvent.click(await screen.findByRole("button", { name: "Has budget" }));
    const select = await screen.findByRole("combobox", { name: "AI field" });
    expect(screen.getByRole("option", { name: "(not applied: the AI fields did not load)" })).toBeTruthy();
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    fireEvent.change(select, { target: { value: "" } });
    await vi.waitFor(() => expect(screen.queryByRole("combobox", { name: "AI field" })).toBeNull());
  });

  it("the stages editor's tracker line reads again and shows the checklist", async () => {
    let down = true;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      if (String(u).includes("/api/coach/remote/trackers")) return down ? bad() : ok({ trackers: [{ id: "t1", name: "Budget", active: true }] });
      return ok({ views: [] });
    }));
    render(<DealBoard {...props} stages={[{ name: "Contract", kind: "open", requires: ["t1"] } as never]} canEditStages />);
    fireEvent.click(screen.getByRole("button", { name: /Stages/ }));
    const line = await lineOf(/Couldn.t load your trackers/);
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Budget")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load your trackers/)).toBeNull();
  });

  it("a failed playbook read says so without Loading…, and Try again shows the playbook", async () => {
    let down = true;
    vi.stubGlobal("fetch", vi.fn(async () => (down ? bad() : ok({ playbook: null, byType: {}, builtIns: { meddicc: { name: "MEDDICC", elements: [] } } }))));
    render(<PlaybookPicker onSaved={() => {}} />);
    const line = await lineOf(/Couldn.t load the playbook/);
    expect(screen.queryByText(/Loading…/)).toBeNull();
    down = false;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/None chosen yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Use MEDDICC" })).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the playbook/)).toBeNull();
  });
});
