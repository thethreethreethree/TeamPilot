// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Sweep 2026-12-26. Prepare it now and Draft an email / Draft a text are paid AI runs the server stores. A lost answer used
 * to say "Couldn't prepare the brief." / "Couldn't write the follow-up." and free the button while the run could still be
 * paying, so one more press paid twice. Now the stored result is read back: there → shown; not yet and inside the route's
 * time from the press → held behind a read-only Check again; past it with a clean read → "… again anyway"; a failed read
 * → held behind a Try again that only reads.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { MacroCallView } from "../MacroCallView";

const BUSY = "This is still being worked on. Check again in a minute.";
const NO_BRIEF = { available: true, remote: true, brief: null, review: null, prospect: null, label: "Ben", isOwner: true };
const A_BRIEF = {
  ...NO_BRIEF,
  brief: { id: "b1", createdAt: "2026-12-25T10:00:30Z", keyPoints: [{ text: "Ben wants a second rep.", seq: 1 }], nextSteps: [], nextMeeting: { agenda: [], bringUp: [], checklist: [] } },
};
const PREP_RUNNING = "The server has not answered yet, so the brief may still be being prepared. Use Check again in a minute to read it before preparing it again, so it is not run twice.";
const PREP_UNREAD = "The server did not answer, so the brief may have been prepared, and it could not be read. Use Try again to read it before preparing it again, so it is not run twice.";
const PREP_NONE = "The server did not answer, and the brief read again is still not there after the time it could take, so it was probably not prepared. Press Prepare it again anyway to prepare it.";
const EMAIL_RUNNING = "The server has not answered yet, so the email draft may still be being written. Use Check again in a minute to read your drafts before drafting again, so it is not run twice.";
const EMAIL_UNREAD = "The server did not answer, so the email draft may have been written, and your drafts could not be read. Use Try again to read them before drafting again, so it is not run twice.";
const EMAIL_NONE = "The server did not answer, and your drafts read again show no new email draft after the time it could take, so it was probably not written. Press Draft an email again anyway to write it.";
const OLD_DRAFT = { id: "d0", channel: "email", subject: "Old", body: "An earlier email.", createdAt: "2026-12-20T10:00:00Z" };
const NEW_DRAFT = { id: "d1", channel: "email", subject: "Next steps", body: "Hi Ben, as promised.", createdAt: "2026-12-25T10:00:20Z" };

const res = (body: unknown, status = 200) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
const st = {
  briefPosts: 0,
  followupPosts: 0,
  brief: NO_BRIEF as unknown,
  briefReads: 0,
  briefFails: false,
  drafts: [OLD_DRAFT] as unknown[],
  draftReads: 0,
  draftFails: false,
  briefPost: (() => Promise.reject(new TypeError("Failed to fetch"))) as () => Promise<unknown>,
  followupPost: (() => Promise.reject(new TypeError("Failed to fetch"))) as () => Promise<unknown>,
};
function serve() {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
    if (url.includes("/summarize")) return res({ summary: null });
    if (url.includes("/pitch-score")) return res({ pitch: null });
    if (url.includes("/pipeline-link")) return res({ remote: true, live: false, isOwner: true, label: "Ben", prospect: null, options: [] });
    if (url.includes("/contacts")) return res({ contacts: [], suggestions: [] });
    if (url.includes("/followup") && init?.method === "POST") { st.followupPosts += 1; return st.followupPost(); }
    if (url.includes("/followup")) {
      st.draftReads += 1;
      if (st.draftFails && st.draftReads > 1) return res({ error: "x" }, 500);
      return res({ available: true, drafts: st.drafts });
    }
    if (url.includes("/brief") && init?.method === "POST") { st.briefPosts += 1; return st.briefPost(); }
    if (url.includes("/brief")) {
      st.briefReads += 1;
      if (st.briefFails && st.briefReads > 1) return res({ error: "x" }, 500);
      return res(st.brief);
    }
    return res({}, 404);
  }));
}
beforeEach(() => {
  window.localStorage.clear();
  Object.assign(st, { briefPosts: 0, followupPosts: 0, brief: NO_BRIEF, briefReads: 0, briefFails: false, drafts: [OLD_DRAFT], draftReads: 0, draftFails: false });
  st.briefPost = () => Promise.reject(new TypeError("Failed to fetch"));
  st.followupPost = () => Promise.reject(new TypeError("Failed to fetch"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
  serve();
});
afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const control = (text: string, root: HTMLElement = document.body) => {
  const el = within(root).getAllByText(text).map((n) => n.closest("button")).find(Boolean);
  if (!el) throw new Error(`No button reads "${text}"`);
  return el as HTMLButtonElement;
};
const findControl = (text: string) => waitFor(() => control(text));
const lineOf = async (text: string, role: "status" | "alert") => (await screen.findByText(text)).closest(`[role="${role}"]`) as HTMLElement;

describe("Prepare it now: a lost answer", () => {
  it("is held with a role=status line, and a Check again that finds the stored brief shows it", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Prepare it now"));
    const line = await lineOf(PREP_RUNNING, "status");
    expect(line).toBeTruthy();
    expect(control("Prepare it now").disabled).toBe(true);
    expect(screen.queryByText("Couldn't prepare the brief.")).toBeNull();
    st.brief = A_BRIEF;
    fireEvent.click(control("Check again", line));
    expect(await screen.findByText("Ben wants a second rep.")).toBeTruthy();
    expect(screen.queryByText(PREP_RUNNING)).toBeNull();
    expect(st.briefPosts).toBe(1);
  });

  it("a stored brief read back straight away is shown, with nothing held", async () => {
    st.briefPost = () => {
      st.brief = A_BRIEF;
      return Promise.reject(new TypeError("Failed to fetch"));
    };
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Prepare it now"));
    expect(await screen.findByText("Ben wants a second rep.")).toBeTruthy();
    expect(screen.queryByText(PREP_RUNNING)).toBeNull();
  });

  it("past the route's time with a clean read and no brief: Prepare it again anyway, which sends once", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Prepare it now"));
    const line = await lineOf(PREP_RUNNING, "status");
    vi.setSystemTime(Date.now() + 76_000);
    fireEvent.click(control("Check again", line));
    expect(await lineOf(PREP_NONE, "status")).toBeTruthy();
    const again = await findControl("Prepare it again anyway");
    expect(again.disabled).toBe(false);
    st.briefPost = () => res(A_BRIEF);
    fireEvent.click(again);
    expect(await screen.findByText("Ben wants a second rep.")).toBeTruthy();
    expect(st.briefPosts).toBe(2);
  });

  it("a failed read holds the button behind Try again, which only reads, and a second failure says it still did not load", async () => {
    st.briefFails = true;
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Prepare it now"));
    const line = await lineOf(PREP_UNREAD, "alert");
    expect(control("Prepare it now").disabled).toBe(true);
    const reads = st.briefReads;
    fireEvent.click(control("Try again", line));
    await within(line).findByText(/It still did not load\./);
    expect(st.briefReads).toBe(reads + 1);
    expect(st.briefPosts).toBe(1);
    expect(control("Prepare it now").disabled).toBe(true);
  });

  it("another run already briefing the call: its sentence, held the same way", async () => {
    st.briefPost = () => res({ error: BUSY, building: true }, 409);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Prepare it now"));
    expect(await lineOf(BUSY, "status")).toBeTruthy();
    expect(control("Prepare it now").disabled).toBe(true);
  });
});

describe("Draft an email: a lost answer", () => {
  it("is held with a role=status line, and a draft made since the press, read back, is shown", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Draft an email"));
    const line = await lineOf(EMAIL_RUNNING, "status");
    expect(control("Draft an email").disabled).toBe(true);
    expect(control("Draft a text").disabled).toBe(false);
    expect(screen.queryByText("Couldn't write the follow-up.")).toBeNull();
    st.drafts = [NEW_DRAFT, OLD_DRAFT];
    fireEvent.click(control("Check again", line));
    expect(await screen.findByText("Hi Ben, as promised.")).toBeTruthy();
    expect(screen.queryByText(EMAIL_RUNNING)).toBeNull();
    expect(st.followupPosts).toBe(1);
  });

  it("past the route's time with a clean read and no new draft: Draft an email again anyway, which sends once", async () => {
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Draft an email"));
    const line = await lineOf(EMAIL_RUNNING, "status");
    vi.setSystemTime(Date.now() + 76_000);
    fireEvent.click(control("Check again", line));
    expect(await lineOf(EMAIL_NONE, "status")).toBeTruthy();
    const again = await findControl("Draft an email again anyway");
    expect(again.disabled).toBe(false);
    st.followupPost = () => res({ draft: NEW_DRAFT, stored: true });
    fireEvent.click(again);
    expect(await screen.findByText("Hi Ben, as promised.")).toBeTruthy();
    expect(st.followupPosts).toBe(2);
  });

  it("a failed read holds the button behind Try again, which only reads, and a second failure says it still did not load", async () => {
    st.draftFails = true;
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Draft an email"));
    const line = await lineOf(EMAIL_UNREAD, "alert");
    expect(control("Draft an email").disabled).toBe(true);
    const reads = st.draftReads;
    fireEvent.click(control("Try again", line));
    await within(line).findByText(/It still did not load\./);
    expect(st.draftReads).toBe(reads + 1);
    expect(st.followupPosts).toBe(1);
  });

  it("another press already writing it: its sentence, held the same way", async () => {
    st.followupPost = () => res({ error: BUSY, building: true }, 409);
    render(<MacroCallView sessionId="s1" onFullView={() => {}} />);
    fireEvent.click(await findControl("Draft an email"));
    expect(await lineOf(BUSY, "status")).toBeTruthy();
    expect(control("Draft an email").disabled).toBe(true);
  });
});
