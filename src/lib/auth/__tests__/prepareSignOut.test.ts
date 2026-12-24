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
// The stored session the sign-out reads its own server sign-in time from (no request).
const session = vi.hoisted(() => ({ signedInAt: null as string | null, throws: false }));
vi.mock("@/lib/supabase/client", () => ({
  supabaseEnabled: true,
  createClient: () => ({
    auth: {
      getSession: async () => {
        if (session.throws) throw new Error("storage unavailable");
        return { data: { session: session.signedInAt ? { user: { last_sign_in_at: session.signedInAt } } : null } };
      },
    },
  }),
}));
import { markUnconfirmedReply, readUnconfirmedReply } from "@/lib/care/unconfirmedReply";
import { clearPersonalBrowserData, prepareSignOut, PERSONAL_KEYS, PERSONAL_PREFIXES, markChosenSignOut, signOutWasChosen, clearChosenSignOutBefore } from "../prepareSignOut";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  release.mockClear();
});

describe("clearPersonalBrowserData", () => {
  // Cross-exam round 20: a C.A.R.E reply kept in memory (this tab's storage refused it) ends with the session too.
  it("forgets the possibly-sent replies kept in memory", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    markUnconfirmedReply("a", "Refund sent", false);
    expect(readUnconfirmedReply("a", "Refund sent")).not.toBeNull();
    spy.mockRestore();
    clearPersonalBrowserData();
    expect(readUnconfirmedReply("a", "Refund sent")).toBeNull();
  });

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

describe("the tab keeps its owner through the clear (cross-exam round 11)", () => {
  it("drafts go, the tab's owner tag stays, so what is kept afterwards still has an owner", () => {
    sessionStorage.setItem("elostate.browserOwner.v1", "abc");
    sessionStorage.setItem("care:reply-draft.v1", "{}");
    clearPersonalBrowserData();
    expect(sessionStorage.getItem("care:reply-draft.v1")).toBeNull();
    expect(sessionStorage.getItem("elostate.browserOwner.v1")).toBe("abc");
  });
  it("an untagged tab stays untagged", () => {
    sessionStorage.setItem("care:reply-draft.v1", "{}");
    clearPersonalBrowserData();
    expect(sessionStorage.length).toBe(0);
  });
});

describe("a chosen sign-out is marked for the other tabs (supervisor round 11)", () => {
  it("prepareSignOut marks it, and its own clearing keeps the mark", async () => {
    expect(signOutWasChosen()).toBe(false);
    await prepareSignOut();
    expect(signOutWasChosen()).toBe(true);
  });
  it("standing until cleared, twelve hours at most; missing, damaged or future marks are not chosen", () => {
    markChosenSignOut();
    const at = Number(localStorage.getItem("elostate.signOutChosenAt.v1"));
    const H12 = 12 * 60 * 60 * 1000;
    expect(signOutWasChosen(at + 5 * 60_000)).toBe(true);
    expect(signOutWasChosen(at + H12 - 1)).toBe(true);
    expect(signOutWasChosen(at + H12)).toBe(false);
    expect(signOutWasChosen(at - 1)).toBe(false);
    localStorage.setItem("elostate.signOutChosenAt.v1", "soon");
    expect(signOutWasChosen()).toBe(false);
    localStorage.setItem("elostate.signOutChosenAt.v1", "0");
    expect(signOutWasChosen()).toBe(false);
    localStorage.removeItem("elostate.signOutChosenAt.v1");
    expect(signOutWasChosen()).toBe(false);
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

describe("the next sign-in clears a chosen sign-out (cross-exam round 13)", () => {
  it("only a sign-in after the mark clears it; one before it, an unreadable time or none keeps it", () => {
    markChosenSignOut();
    const at = Number(localStorage.getItem("elostate.signOutChosenAt.v1"));
    clearChosenSignOutBefore(new Date(at - 1).toISOString());
    clearChosenSignOutBefore(new Date(at).toISOString());
    clearChosenSignOutBefore("yesterday");
    clearChosenSignOutBefore(null);
    clearChosenSignOutBefore(undefined);
    expect(signOutWasChosen()).toBe(true);
    clearChosenSignOutBefore(new Date(at + 1).toISOString());
    expect(signOutWasChosen()).toBe(false);
    expect(localStorage.getItem("elostate.signOutChosenAt.v1")).toBeNull();
  });
});

describe("the mark is judged by the server's clock when it has one (cross-exam and supervisor round 16)", () => {
  // The browser's clock runs ten minutes fast. The sign-out ends a session that began at 09:00 server time; the next
  // sign-in is at 09:05 server time, which is BEFORE the browser's Date.now() for the mark.
  const SESSION = "2026-12-24T09:00:00.000Z";
  const fast = Date.parse("2026-12-24T09:12:00.000Z");
  it("a later server sign-in clears it, even when the browser clock is fast", () => {
    const spy = vi.spyOn(Date, "now").mockReturnValue(fast);
    markChosenSignOut(SESSION);
    clearChosenSignOutBefore("2026-12-24T09:05:00.000Z");
    expect(localStorage.getItem("elostate.signOutChosenAt.v1")).toBeNull();
    expect(localStorage.getItem("elostate.signOutChosenFrom.v1")).toBeNull();
    spy.mockRestore();
  });
  it("a page of the same session (same sign-in time) does not clear it, even when the browser clock is slow", () => {
    const spy = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-24T08:00:00.000Z"));
    markChosenSignOut(SESSION);
    clearChosenSignOutBefore(SESSION);
    expect(localStorage.getItem("elostate.signOutChosenAt.v1")).not.toBeNull();
    spy.mockRestore();
  });
  it("an unreadable session time is not stored, and the browser's clock decides as before", () => {
    markChosenSignOut("not a time");
    expect(localStorage.getItem("elostate.signOutChosenFrom.v1")).toBeNull();
    markChosenSignOut(SESSION);
    markChosenSignOut(null);
    expect(localStorage.getItem("elostate.signOutChosenFrom.v1")).toBeNull();
  });
});

describe("prepareSignOut marks the sign-out with the session's own server time", () => {
  it("stores when the stored session began", async () => {
    session.signedInAt = "2026-12-24T09:00:00.000Z";
    session.throws = false;
    await prepareSignOut();
    expect(localStorage.getItem("elostate.signOutChosenFrom.v1")).toBe("2026-12-24T09:00:00.000Z");
    expect(signOutWasChosen()).toBe(true);
  });
  it("still marks the sign-out when the session cannot be read", async () => {
    session.throws = true;
    await prepareSignOut();
    expect(localStorage.getItem("elostate.signOutChosenFrom.v1")).toBeNull();
    expect(signOutWasChosen()).toBe(true);
    session.throws = false;
  });
});

