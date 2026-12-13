// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { TrainingManager } from "../TrainingManager";

/** C-ENAB-25: the manager sees who is certified on what — the first passing attempt per scenario, per rep. */
const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
const A = (id: string, repId: string, repName: string, title: string, attempts: Array<{ score: number; passed: boolean | null; createdAt: string }>) => ({
  id, repId, repName, dueAt: "2026-12-20T00:00:00Z", state: attempts.some((t) => t.passed) ? "passed" : "not_passed_yet", best: Math.max(0, ...attempts.map((t) => t.score)), scenario: { title, pass_score: 70, difficulty: "easy" }, attempts,
});
let assignments: unknown[] = [];
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url.startsWith("/api/coach/remote/scenarios")) return json({ scenarios: [], tags: [], stages: [], items: [] });
    if (url.startsWith("/api/coach/remote/assignments")) return json({ assignments });
    if (url === "/api/coach/remote/assignable-reps") return json({ members: [] });
    return json({}, false);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("TrainingManager — certified", () => {
  it("lists each certified rep with their scenarios; a rep with no pass is not listed", async () => {
    assignments = [
      A("a1", "r1", "Dana", "Price pushback", [{ score: 81, passed: true, createdAt: "2026-12-03T10:00:00Z" }]),
      A("a2", "r2", "Lee", "Opening", [{ score: 40, passed: false, createdAt: "2026-12-03T10:00:00Z" }]),
    ];
    render(<TrainingManager />);
    const box = await screen.findByRole("region", { name: "Certified" });
    expect(box.textContent).toContain("Dana · 1 certified: Price pushback (81/100, 2026-12-03)");
    expect(box.textContent).not.toContain("Lee");
  });
  it("nobody certified shows no Certified section", async () => {
    assignments = [A("a2", "r2", "Lee", "Opening", [{ score: 40, passed: false, createdAt: "2026-12-03T10:00:00Z" }])];
    render(<TrainingManager />);
    await screen.findByText("Opening");
    expect(screen.queryByRole("region", { name: "Certified" })).toBeNull();
  });
});
