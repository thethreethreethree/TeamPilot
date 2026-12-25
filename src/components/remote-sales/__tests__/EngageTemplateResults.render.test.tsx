// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { EngageTemplateResults } from "../EngageTemplateResults";

/**
 * Engage → Analytics → Templates (0553; C-ENG-05). Pinned: each template with emails, people, replied and the reply
 * rate; a removed or unseen template is named as such; a failed read, "not switched on yet" and "none yet" are each
 * said in words, never an empty table.
 */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const serve = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("EngageTemplateResults", () => {
  it("lists each template with its results", async () => {
    serve(200, { available: true, days: 30, templates: [
      { templateId: "t1", name: "After demo", removed: false, sent: 8, people: 4, replied: 1 },
      { templateId: "t2", name: "Old recap", removed: true, sent: 2, people: 2, replied: 2 },
      { templateId: "t3", name: null, removed: false, sent: 1, people: 1, replied: 0 },
    ] });
    render(<EngageTemplateResults days={30} />);
    const row = (await screen.findByText("After demo")).closest("tr")!;
    expect([...row.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["After demo", "8", "4", "1", "25%"]);
    expect(screen.getByText("Old recap").closest("td")!.textContent).toBe("Old recap(removed)");
    expect(screen.getByText("A template you can't see")).toBeTruthy();
  });
  it("a failed read, not switched on, and none yet are each said", async () => {
    serve(500, {});
    render(<EngageTemplateResults days={30} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    cleanup();
    serve(200, { available: false, days: 30, templates: [] });
    render(<EngageTemplateResults days={30} />);
    expect(await screen.findByText(/start once this update is switched on/)).toBeTruthy();
    cleanup();
    serve(200, { available: true, days: 90, templates: [] });
    render(<EngageTemplateResults days={90} />);
    expect(await screen.findByText(/No email step was marked done from a template in the last 90 days/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("a failed read offers Try again, which reads again (2026-12-24 sweep)", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", f);
    render(<EngageTemplateResults days={30} />);
    await screen.findByText(/Couldn.t load the template results/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
  });
});
