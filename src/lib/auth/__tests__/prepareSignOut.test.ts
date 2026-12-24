// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Review 2026-12-15: on a shared computer the next person read the previous person's drafts, because the browser kept
 * them under fixed names. Sign-out clears what is the person's own and keeps the computer's display preferences.
 */
const release = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/notifications/releasePushOnSignOut", () => ({ releasePushOnSignOut: release }));
const resetDay = vi.hoisted(() => vi.fn());
vi.mock("@/lib/finance/useCompanyDay", () => ({ resetCompanyDayCache: resetDay }));
import { clearPersonalBrowserData, prepareSignOut, PERSONAL_KEYS, PERSONAL_PREFIXES } from "../prepareSignOut";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  release.mockClear();
});

describe("clearPersonalBrowserData", () => {
  it("removes drafts and personal markers, keeps display preferences", () => {
    localStorage.setItem("execos.dialogue.v1.decision", JSON.stringify({ state: { problem: "Our biggest client may leave" } }));
    localStorage.setItem("execos.diagnosis.run.v1", "{}");
    localStorage.setItem("teampilot:course-draft:new", "{}");
    localStorage.setItem("teampilot:course-draft:c1", "{}");
    localStorage.setItem("elostate.pendingInvite.v1", "{}");
    localStorage.setItem("elostate.pendingRedeem.v1", "1");
    localStorage.setItem("elostate.notifications.last_read.v1", "1");
    localStorage.setItem("execos.theme.v1", "dark");
    localStorage.setItem("elostate-sidebar-collapsed", "1");
    sessionStorage.setItem("chat-draft", "hello");
    clearPersonalBrowserData();
    expect(Object.keys(localStorage).sort()).toEqual(["elostate-sidebar-collapsed", "execos.theme.v1"]);
    expect(sessionStorage.length).toBe(0);
  });
  it("forgets the company day finance pages share, so the next person gets their own company's", () => {
    resetDay.mockClear();
    clearPersonalBrowserData();
    expect(resetDay).toHaveBeenCalledTimes(1);
  });
  it("prepareSignOut releases push first, then clears", async () => {
    localStorage.setItem("execos.diagnosis.run.v1", "{}");
    await prepareSignOut();
    expect(release).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("execos.diagnosis.run.v1")).toBeNull();
  });
});

describe("drift guard: the names cleared are the names the features write", () => {
  const src = (p: string) => readFileSync(p, "utf8");
  it.each([
    ["src/lib/diagnosis/persistence.ts", "execos.diagnosis.run.v1"],
    ["src/lib/team/pendingInvite.ts", "elostate.pendingInvite.v1"],
    ["src/lib/team/pendingInvite.ts", "elostate.pendingRedeem.v1"],
    ["src/lib/notifications/state.ts", "elostate.notifications.last_read.v1"],
    ["src/lib/dialogues/persistence.ts", "execos.dialogue.v1."],
    ["src/components/sales-coach/CourseManager.tsx", "teampilot:course-draft:"],
  ])("%s writes %s", (file, name) => {
    expect(src(file)).toContain(name);
    expect([...PERSONAL_KEYS, ...PERSONAL_PREFIXES] as string[]).toContain(name);
  });
});
