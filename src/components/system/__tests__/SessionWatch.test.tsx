// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, waitFor, screen, within, fireEvent } from "@testing-library/react";

const auth = vi.hoisted(() => ({
  cb: null as null | ((e: string, s: { user?: { id: string } } | null) => void),
  unsub: vi.fn(),
  getUser: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: typeof auth.cb) => {
        auth.cb = cb;
        return { data: { subscription: { unsubscribe: auth.unsub } } };
      },
      getUser: auth.getUser,
    },
  }),
}));
import { SessionWatch, signInPathFor } from "../SessionWatch";
import { markChosenSignOut } from "@/lib/auth/prepareSignOut";
import { useState } from "react";

const loc = {
  pathname: "/dashboard/remote-sales/calls/abc",
  search: "",
  href: "https://app.test/dashboard/remote-sales/calls/abc",
  origin: "https://app.test",
  replace: vi.fn(),
  reload: vi.fn(),
};
const real = window.location;
beforeEach(() => {
  auth.cb = null;
  auth.unsub.mockClear();
  auth.getUser.mockReset();
  loc.replace.mockClear();
  loc.reload.mockClear();
  loc.pathname = "/dashboard/remote-sales/calls/abc";
  window.localStorage.clear();
  Object.defineProperty(window, "location", { configurable: true, value: loc });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { configurable: true, value: real });
});

describe("SessionWatch: a tab follows the browser's session", () => {
  it("a sign-out chosen in another tab: leaves for sign-in, with no way back to the previous page", () => {
    render(<SessionWatch userId="u1" />);
    markChosenSignOut();
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledWith("/login");
  });
  it("from Sales Coach, goes to the branded sign-in", () => {
    loc.pathname = "/dashboard/sales-coach/scoreboard";
    render(<SessionWatch userId="u1" />);
    markChosenSignOut();
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledWith("/sales-coach/login");
  });
  it("a session that ended (another tab's check removed it): back to this page after sign-in (supervisor round 11)", () => {
    render(<SessionWatch userId="u1" />);
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledWith("/login?next=%2Fdashboard%2Fremote-sales%2Fcalls%2Fabc");
  });
  it("a chosen mark over twelve hours old reads as an ended session", () => {
    render(<SessionWatch userId="u1" />);
    window.localStorage.setItem("elostate.signOutChosenAt.v1", String(Date.now() - 12 * 60 * 60 * 1000 - 1000));
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledWith("/login?next=%2Fdashboard%2Fremote-sales%2Fcalls%2Fabc");
  });
  it("reloads as the new person when someone else signs in, and ignores the same person", () => {
    render(<SessionWatch userId="u1" />);
    auth.cb!("SIGNED_IN", { user: { id: "u1" } });
    auth.cb!("TOKEN_REFRESHED", { user: { id: "u1" } });
    expect(loc.reload).not.toHaveBeenCalled();
    auth.cb!("SIGNED_IN", { user: { id: "u2" } });
    expect(loc.reload).toHaveBeenCalledTimes(1);
  });
  it("does nothing without a signed-in person, and stops listening when it unmounts", () => {
    render(<SessionWatch userId={null} />);
    expect(auth.cb).toBeNull();
    const { unmount } = render(<SessionWatch userId="u1" />);
    unmount();
    expect(auth.unsub).toHaveBeenCalled();
  });
  it("signInPathFor", () => {
    expect(signInPathFor("/dashboard")).toBe("/login");
    expect(signInPathFor("/dashboard/sales-coach")).toBe("/sales-coach/login");
  });
});

describe("SessionWatch: a session ended elsewhere is noticed from this tab's own reads (supervisor round 9)", () => {
  const BACK_HERE = "/login?next=%2Fdashboard%2Fremote-sales%2Fcalls%2Fabc";
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let base: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    base = vi.fn();
    vi.stubGlobal("fetch", base);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("a signed-out 401, and the auth server agrees: the tab leaves for sign-in", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 403, name: "AuthApiError" } });
    render(<SessionWatch userId="u1" />);
    const res = await window.fetch("/api/coach/remote/deals");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Not authenticated." }); // the caller still reads its own answer
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
  });

  it("the auth server says the session is alive: the tab stays", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/coach/remote/deals");
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it("the check cannot reach the auth server: the tab stays", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 0, name: "AuthRetryableFetchError" } });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/coach/remote/deals");
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it("the MFA step, couldn't be verified, a 403 and another site's 401 ask nothing", async () => {
    render(<SessionWatch userId="u1" />);
    base.mockResolvedValueOnce(answer(401, { error: "Enter the code", mfa: true }));
    await window.fetch("/api/finance/ap");
    base.mockResolvedValueOnce(answer(401, { error: "Your sign-in couldn't be verified. Sign in again.", unverified: true }));
    await window.fetch("/api/finance/ap");
    base.mockResolvedValueOnce(answer(403, { error: "You do not have access to this." }));
    await window.fetch("/api/finance/ap");
    base.mockResolvedValueOnce(answer(401, { error: "Not authenticated." }));
    await window.fetch("https://elsewhere.test/api/x");
    base.mockResolvedValueOnce(answer(401, { error: "Not authenticated." }));
    await window.fetch("/not-api/page");
    await new Promise((r) => setTimeout(r, 0));
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it("many signed-out answers at once ask once", async () => {
    base.mockImplementation(async () => answer(401, { error: "Not authenticated." }));
    let release: (v: unknown) => void = () => {};
    auth.getUser.mockReturnValue(new Promise((r) => (release = r)));
    render(<SessionWatch userId="u1" />);
    await Promise.all([window.fetch("/api/a"), window.fetch("/api/b"), window.fetch(new Request("https://app.test/api/c"))]);
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(1));
    release({ data: { user: null }, error: { status: 401, name: "AuthApiError" } });
    await waitFor(() => expect(loc.replace).toHaveBeenCalledTimes(1));
  });

  // supabase-js turns a revoked session (session_not_found) into AuthSessionMissingError with status 400 (cross-exam
  // round 9): that is the answer a person signed out everywhere actually produces.
  it("a revoked session, in the shape supabase-js gives it, sends the tab to sign-in and back to this page", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 400, name: "AuthSessionMissingError" } });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/care/agent/conversations/c1");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
  });

  it("keeps the query too, and Sales Coach goes to its own sign-in", async () => {
    loc.pathname = "/dashboard/sales-coach/recordings/r1";
    loc.search = "?t=42";
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401, name: "AuthApiError" } });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/coach/x");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith("/sales-coach/login?next=%2Fdashboard%2Fsales-coach%2Frecordings%2Fr1%3Ft%3D42"));
    loc.pathname = "/dashboard/remote-sales/calls/abc";
    loc.search = "";
  });

  it("after one check finds the session alive, a later signed-out answer is checked again", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser
      .mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null })
      .mockResolvedValueOnce({ data: { user: null }, error: { status: 403, name: "AuthApiError" } });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/a");
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(loc.replace).not.toHaveBeenCalled();
    await window.fetch("/api/b");
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
  });

  it("the sign-out the check itself causes leaves once, back to this page", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockImplementation(async () => {
      auth.cb!("SIGNED_OUT", null); // supabase-js removes the dead session before it answers
      return { data: { user: null }, error: { status: 400, name: "AuthSessionMissingError" } };
    });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(loc.replace).toHaveBeenCalledTimes(1);
    expect(loc.replace).toHaveBeenCalledWith(BACK_HERE);
  });

  it("a sign-out during a check that cannot decide still leaves, and a later sign-out makes no second move", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockImplementation(async () => {
      auth.cb!("SIGNED_OUT", null);
      return { data: { user: null }, error: { status: 0, name: "AuthRetryableFetchError" } };
    });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
    loc.replace.mockClear();
    auth.cb!("SIGNED_OUT", null); // cross-exam round 10: a second move would drop ?next=
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it("a 400 that is not the missing-session answer leaves the tab where it is", async () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 400, name: "AuthApiError" } });
    render(<SessionWatch userId="u1" />);
    await window.fetch("/api/a");
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(loc.replace).not.toHaveBeenCalled();
  });

  // Supervisor rounds 10 and 11: leaving at once threw away a half-written message or a half-filled form.
  const ended = () => {
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 400, name: "AuthSessionMissingError" } });
  };
  it("typed in a text box on this page: the tab stays and says so, with a Sign in link back here", async () => {
    ended();
    render(
      <>
        <textarea aria-label="Message" defaultValue="" />
        <SessionWatch userId="u1" />
      </>,
    );
    fireEvent.input(screen.getByLabelText("Message"), { target: { value: "Half a message to the team" } });
    await window.fetch("/api/chat/topics/t1/messages");
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("Your sign-in has ended. Sign in again in a new tab, then come back here.");
    const link = within(notice).getByRole("link", { name: "Sign in again in a new tab" });
    expect(link.getAttribute("href")).toBe(BACK_HERE);
    // A new tab, so this page and its typing stay (supervisor round 13).
    expect(link.getAttribute("target")).toBe("_blank");
    expect(notice.textContent).toContain("Everything on this page stays here.");
    expect(loc.replace).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Half a message to the team");
  });
  it("a form of plain inputs (an expense) holds too, and so does a choice changed in a select", async () => {
    ended();
    render(
      <>
        <input aria-label="Amount" defaultValue="" />
        <select aria-label="Account" defaultValue="a"><option value="a">A</option><option value="b">B</option></select>
        <SessionWatch userId="u1" />
      </>,
    );
    fireEvent.change(screen.getByLabelText("Account"), { target: { value: "b" } });
    await window.fetch("/api/finance/expenses");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(loc.replace).not.toHaveBeenCalled();
  });
  it("boxes the app filled, with nothing typed, do not hold the tab", async () => {
    ended();
    render(
      <>
        <textarea aria-label="Saved prompt" defaultValue="Be kind to customers" />
        <input aria-label="Name" defaultValue="Dana" />
        <SessionWatch userId="u1" />
      </>,
    );
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("typing in a box that left with its page does not hold the next page", async () => {
    ended();
    const { rerender } = render(
      <>
        {<input aria-label="Search" defaultValue="" />}
        <SessionWatch userId="u1" />
      </>,
    );
    loc.pathname = "/dashboard/finance/expenses";
    fireEvent.input(screen.getByLabelText("Search"), { target: { value: "acme" } });
    loc.pathname = "/dashboard/remote-sales/calls/abc";
    rerender(
      <>
        {null}
        <SessionWatch userId="u1" />
      </>,
    );
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
  });
  it("text typed in a box that stays across page changes (the layout's Ask Jeff) still holds the tab (cross-exam round 14)", async () => {
    ended();
    render(
      <>
        <textarea aria-label="Ask Jeff" defaultValue="" />
        <SessionWatch userId="u1" />
      </>,
    );
    loc.pathname = "/dashboard/finance/expenses";
    fireEvent.input(screen.getByLabelText("Ask Jeff"), { target: { value: "How do I set a goal" } });
    loc.pathname = "/dashboard/remote-sales/calls/abc";
    await window.fetch("/api/a");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(loc.replace).not.toHaveBeenCalled();
  });
  it("an ended session heard from another tab holds a page with typing too", async () => {
    render(
      <>
        <input aria-label="Amount" defaultValue="" />
        <SessionWatch userId="u1" />
      </>,
    );
    fireEvent.input(screen.getByLabelText("Amount"), { target: { value: "40" } });
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).not.toHaveBeenCalled();
    expect((await screen.findByRole("alert")).textContent).toContain("Your sign-in has ended");
  });
  it("a held tab follows a chosen sign-out at once, to a bare sign-in; an ended-session event moves nothing", async () => {
    ended();
    render(
      <>
        <textarea aria-label="Message" defaultValue="" />
        <SessionWatch userId="u1" />
      </>,
    );
    fireEvent.input(screen.getByLabelText("Message"), { target: { value: "Half a message" } });
    await window.fetch("/api/chat/topics/t1/messages");
    await screen.findByRole("alert");
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).not.toHaveBeenCalled();
    markChosenSignOut();
    auth.cb!("SIGNED_OUT", null);
    expect(loc.replace).toHaveBeenCalledTimes(1);
    expect(loc.replace).toHaveBeenCalledWith("/login");
  });
  it("the same person signing in again lifts the notice, and a later ended session is noticed again", async () => {
    ended();
    render(
      <>
        <textarea aria-label="Message" defaultValue="" />
        <SessionWatch userId="u1" />
      </>,
    );
    fireEvent.input(screen.getByLabelText("Message"), { target: { value: "Half a message" } });
    await window.fetch("/api/a");
    await screen.findByRole("alert");
    // The auth server confirms the session before the notice lifts (cross-exam round 13).
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null });
    auth.cb!("SIGNED_IN", { user: { id: "u1" } });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(loc.reload).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Half a message");
    await window.fetch("/api/a");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(auth.getUser).toHaveBeenCalledTimes(3);
  });

  it("without a signed-in person nothing is watched, and unmounting puts the page's fetch back", () => {
    render(<SessionWatch userId={null} />);
    expect(window.fetch).toBe(base);
    const { unmount } = render(<SessionWatch userId="u1" />);
    expect(window.fetch).not.toBe(base);
    unmount();
    expect(window.fetch).toBe(base);
  });
});

describe("SessionWatch: cross-exam round 13", () => {
  const BACK_HERE = "/login?next=%2Fdashboard%2Fremote-sales%2Fcalls%2Fabc";
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let base: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    base = vi.fn();
    base.mockResolvedValue(answer(401, { error: "Not authenticated." }));
    vi.stubGlobal("fetch", base);
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 400, name: "AuthSessionMissingError" } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("G1: ticking a checkbox is not typing; the tab leaves", async () => {
    render(<><input type="checkbox" aria-label="Select" /><SessionWatch userId="u1" /></>);
    fireEvent.click(screen.getByLabelText("Select"));
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("G2: a reply typed, then sent and cleared, no longer holds the page", async () => {
    render(<><textarea aria-label="Reply" defaultValue="" /><SessionWatch userId="u1" /></>);
    const ta = screen.getByLabelText("Reply") as HTMLTextAreaElement;
    fireEvent.input(ta, { target: { value: "sent already" } });
    ta.value = "";
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
  });

  it("a box typed in that has left the page no longer holds it", async () => {
    // The same SessionWatch stays mounted; only the box goes (a form closed after saving).
    const { rerender } = render(<>{<input aria-label="Amount" />}<SessionWatch userId="u1" /></>);
    fireEvent.input(screen.getByLabelText("Amount"), { target: { value: "120" } });
    const subscribed = auth.cb;
    rerender(<>{null}<SessionWatch userId="u1" /></>);
    expect(auth.cb).toBe(subscribed);
    expect(screen.queryByLabelText("Amount")).toBeNull();
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
  });

  it("an editable region with text typed in it holds the page", async () => {
    render(<><div aria-label="Note" contentEditable suppressContentEditableWarning /><SessionWatch userId="u1" /></>);
    const note = screen.getByLabelText("Note");
    Object.defineProperty(note, "isContentEditable", { configurable: true, value: true });
    note.textContent = "Half a note";
    fireEvent.input(note);
    await window.fetch("/api/a");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it("G3: a chosen sign-out found by this tab's own check (the event missed) goes to a bare sign-in, typed or not", async () => {
    render(<><textarea aria-label="Reply" defaultValue="" /><SessionWatch userId="u1" /></>);
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "x" } });
    markChosenSignOut();
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a page opened by someone who signed in after the chosen sign-out clears it, so their ended session keeps their typing", async () => {
    markChosenSignOut();
    render(<><textarea aria-label="Reply" defaultValue="" /><SessionWatch userId="u2" signedInAt={new Date(Date.now() + 1000).toISOString()} /></>);
    expect(window.localStorage.getItem("elostate.signOutChosenAt.v1")).toBeNull();
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "mine" } });
    await window.fetch("/api/a");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it("a page opened while a chosen sign-out is on its way (its session began before the mark) keeps the mark", () => {
    markChosenSignOut();
    render(<SessionWatch userId="u1" signedInAt={new Date(Date.now() - 60_000).toISOString()} />);
    expect(window.localStorage.getItem("elostate.signOutChosenAt.v1")).not.toBeNull();
    cleanup();
    render(<SessionWatch userId="u1" />);
    expect(window.localStorage.getItem("elostate.signOutChosenAt.v1")).not.toBeNull();
  });

  it("a same-person SIGNED_IN clears the mark only for a sign-in after it; a tab coming back into view does not", () => {
    render(<SessionWatch userId="u1" />);
    markChosenSignOut();
    auth.cb!("SIGNED_IN", { user: { id: "u1", last_sign_in_at: new Date(Date.now() - 60_000).toISOString() } as { id: string } });
    expect(window.localStorage.getItem("elostate.signOutChosenAt.v1")).not.toBeNull();
    auth.cb!("SIGNED_IN", { user: { id: "u1", last_sign_in_at: new Date(Date.now() + 1000).toISOString() } as { id: string } });
    expect(window.localStorage.getItem("elostate.signOutChosenAt.v1")).toBeNull();
  });

  it("a list changed, then reset to its first choice (a form saved), lets the tab go; changed and left, it holds", async () => {
    const { rerender } = render(
      <>
        <select aria-label="Category" defaultValue="travel">
          <option value="travel">Travel</option>
          <option value="meals">Meals</option>
        </select>
        <SessionWatch userId="u1" />
      </>,
    );
    const sel = screen.getByLabelText("Category") as HTMLSelectElement;
    fireEvent.change(sel, { target: { value: "meals" } });
    sel.value = "travel";
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
    rerender(<></>);
    cleanup();
    loc.replace.mockClear();
    render(
      <>
        <select aria-label="Category" defaultValue="travel">
          <option value="travel">Travel</option>
          <option value="meals">Meals</option>
        </select>
        <SessionWatch userId="u1" />
      </>,
    );
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "meals" } });
    await window.fetch("/api/a");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(loc.replace).not.toHaveBeenCalled();
  });

  // Supervisor round 15: the app's lists are controlled (value=), and React never sets defaultSelected for them, so a list
  // changed and put back read as changed for good. Its start is now what it held when first focused.
  it("a controlled list changed and put back lets the tab go; changed and left, it holds", async () => {
    function Controlled() {
      const [v, setV] = useState("");
      return (
        <select aria-label="Account" value={v} onChange={(e) => setV(e.target.value)}>
          <option value="">Account…</option>
          <option value="acc1">Cash</option>
        </select>
      );
    }
    render(<><Controlled /><SessionWatch userId="u1" /></>);
    const sel = screen.getByLabelText("Account") as HTMLSelectElement;
    fireEvent.focusIn(sel);
    fireEvent.change(sel, { target: { value: "acc1" } });
    // Focused again before putting it back: the start stays the first one.
    fireEvent.focusIn(sel);
    fireEvent.change(sel, { target: { value: "" } });
    await window.fetch("/api/a");
    await waitFor(() => expect(loc.replace).toHaveBeenCalledWith(BACK_HERE));
    cleanup();
    loc.replace.mockClear();
    render(<><Controlled /><SessionWatch userId="u1" /></>);
    const again = screen.getByLabelText("Account") as HTMLSelectElement;
    fireEvent.focusIn(again);
    fireEvent.change(again, { target: { value: "acc1" } });
    await window.fetch("/api/a");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(loc.replace).not.toHaveBeenCalled();
  });

  it("G4: a SIGNED_IN the server does not confirm (a refused token coming back into view) leaves the notice up", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 403, name: "AuthApiError" } });
    render(<><textarea aria-label="Reply" defaultValue="" /><SessionWatch userId="u1" /></>);
    fireEvent.input(screen.getByLabelText("Reply"), { target: { value: "x" } });
    await window.fetch("/api/a");
    await screen.findByRole("alert");
    auth.cb!("SIGNED_IN", { user: { id: "u1" } });
    await waitFor(() => expect(auth.getUser).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("alert")).not.toBeNull();
  });

  it("unmounting stops watching typing", async () => {
    const remove = vi.spyOn(document, "removeEventListener");
    const { unmount } = render(<SessionWatch userId="u1" />);
    unmount();
    expect(remove.mock.calls.filter(([t, , c]) => (t === "input" || t === "change") && c === true)).toHaveLength(2);
    remove.mockRestore();
  });
});
