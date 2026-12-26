// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import { readFileSync } from "node:fs";

/**
 * Review round 46.
 * (a) A held removal's Try again only reads: it never sends the removal again.
 * (b) Cancel while a held edit waits closes the editor and puts the comment's words back, so the line that follows a
 *     read never says "Press Save again" with no editor holding the change.
 * (c) A comment or reply whose answer was lost: the comment route checks hidden calls and mentions before its insert, so
 *     a read straight after the press can race the insert. "Again anyway" is offered only once the route's time
 *     (COMMENT_ROUTE_MAX_S, 60 s since review round 47) plus the margin has passed since the press with a read that worked and showed nothing; before that the words are
 *     held behind a role="status" line with a Check again that only reads, and the hold reads once more by itself when
 *     the time is up.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemoteCallComments } from "../RemoteCallComments";
import { COMMENT_ROUTE_MAX_S } from "@/lib/coach/remote/commentRouteWindow";

const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
type M = Record<string, unknown>;
const mine = (detail: string): M => ({ id: "c1", kind: "comment", atSeconds: 5, label: "Comment · 11/25", detail, points: null, authorId: "mgr" });
const res = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

let clock = Date.parse("2026-12-26T10:00:00Z");
beforeEach(() => {
  clock = Date.parse("2026-12-26T10:00:00Z");
  vi.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** reads[i]: what the i-th read after the first answers ("fail" = it fails); later reads repeat the last. */
function stub(first: M[], reads: Array<M[] | "fail">) {
  const st = { posts: [] as string[], patches: [] as unknown[], reads: 0 };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "PATCH") {
      st.patches.push(JSON.parse(String(init.body)));
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    if (init?.method === "POST") {
      st.posts.push(String((JSON.parse(String(init.body)) as { body: string }).body));
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    if (url.startsWith(READ)) {
      const r = st.reads === 0 ? first : reads[Math.min(st.reads - 1, reads.length - 1)]!;
      st.reads += 1;
      return r === "fail" ? res(500, {}) : res(200, { moments: r, viewerId: "mgr", pitchId: "p1", repId: "rep1" });
    }
    if (url === "/api/team") return res(200, { members: [] });
    return res(404, {});
  }));
  render(<RemoteCallComments sessionId="s1" />);
  return st;
}
const item = () => screen.getByText(/Comment · /).closest("li")!;

describe("(a) a held removal", () => {
  it("Try again only reads: the removal is sent once", async () => {
    const st = stub([mine("Ask about the budget")], ["fail", "fail", [mine("Ask about the budget")]]);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toMatch(/the comment may have been removed/));
    const readsBefore = st.reads;
    fireEvent.click(within(item()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toMatch(/It still did not load\./));
    fireEvent.click(within(item()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toBe("The server did not answer, and the comment is still there, so it probably was not removed. Press Remove again anyway to remove it."));
    expect(st.reads).toBe(readsBefore + 2);
    expect(st.patches).toEqual([{ commentId: "c1", remove: true }]);
  });
});

describe("(b) Cancel while a held edit waits", () => {
  it("a later read that does not show the change says so without pointing at a closed editor", async () => {
    stub([mine("Ask about the budget")], ["fail", [mine("Ask about the budget")]]);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Edit comment"), { target: { value: "Ask about the budget first" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toMatch(/Save waits until Try again reads them/));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Edit comment")).toBeNull();
    expect(within(item()).getByRole("alert").textContent).toBe(
      "The server did not answer, so that change may have been saved, and the comments could not be read again. Saving and removing wait until Try again reads them, so you can see whether it was.",
    );
    fireEvent.click(within(item()).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(within(item()).getByRole("alert").textContent).toBe(
        "The server did not answer, and the comments read again do not show that change, so it probably was not saved; edit the comment again if you still want it.",
      ),
    );
    expect(screen.queryByText(/Press Save again/)).toBeNull();
    // Opening the editor again shows the comment's words, not the change, so the line still does not say "Save again".
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect((screen.getByLabelText("Edit comment") as HTMLTextAreaElement).value).toBe("Ask about the budget");
    expect(screen.queryByText(/Press Save again/)).toBeNull();
    // Typing the change again makes "Press Save again anyway" true, and it says so.
    fireEvent.change(screen.getByLabelText("Edit comment"), { target: { value: "Ask about the budget first" } });
    expect(within(item()).getByRole("alert").textContent).toBe("The server did not answer, and the comments read again do not show this change, so it probably was not saved. Press Save again anyway to save it.");
  });
});

const RUNNING = /^The server did not answer, and the comments read again do not show this comment yet, but it may still be being saved/;
const REPLY_RUNNING = /^The server did not answer, and the thread read again does not show this reply yet, but it may still be being sent/;
const toRep = () => screen.getByRole("button", { name: /send to rep/i }) as HTMLButtonElement;
/** Whether "again anyway" was ever on the page, even for one render: a single frame of it is a press away from a second post. */
function watchAgainAnyway() {
  const seen = { any: false };
  const look = () => {
    if (/again anyway/.test(document.body.textContent ?? "")) seen.any = true;
  };
  const obs = new MutationObserver(look);
  obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  return { seen, stop: () => obs.disconnect() };
}
const privately = () => screen.getByRole("button", { name: /Save privately/ }) as HTMLButtonElement;

describe("(c) a comment whose answer was lost, read inside the route's time", () => {
  it("holds both Save buttons behind a status line and a Check again that only reads; after the time a read that works offers again anyway", async () => {
    const st = stub([], [[]]);
    const box = (await screen.findByPlaceholderText("What should the rep hear here?")) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    const watch = watchAgainAnyway();
    fireEvent.click(toRep());
    const line = (await screen.findByText(RUNNING)).closest("[role=status]") as HTMLElement;
    expect(line).toBeTruthy();
    expect(screen.queryByText(/again anyway/)).toBeNull();
    watch.stop();
    expect(watch.seen.any).toBe(false);
    expect(toRep().disabled).toBe(true);
    expect(privately().disabled).toBe(true);
    clock += 10_000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(toRep().disabled).toBe(true);
    expect(st.posts).toHaveLength(1);
    clock += (COMMENT_ROUTE_MAX_S + 6) * 1000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(/probably was not saved\. Press a Save button again anyway/)).getAttribute("role")).toBe("alert");
    expect(screen.queryByText(RUNNING)).toBeNull();
    expect(toRep().disabled).toBe(false);
    expect(privately().textContent).toBe("Save privately again anyway");
    expect(box.value).toBe("Ask about budget");
    expect(st.posts).toHaveLength(1);
  });

  it("a check inside the time that cannot read holds behind Try again, as a first failure", async () => {
    stub([], [[], "fail"]);
    const box = await screen.findByPlaceholderText("What should the rep hear here?");
    fireEvent.change(box, { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    const line = (await screen.findByText(RUNNING)).closest("[role=status]") as HTMLElement;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    const alert = await screen.findByText(/the comments could not be read again\./);
    expect(alert.closest("[role=alert]")).toBeTruthy();
    expect(alert.textContent).not.toContain("It still did not load.");
    expect(toRep().disabled).toBe(true);
  });

  it("the hold reads by itself when the time is up", async () => {
    vi.restoreAllMocks();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const st = stub([], [[]]);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    fireEvent.change(screen.getByPlaceholderText("What should the rep hear here?"), { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByText(RUNNING)).toBeTruthy();
    const reads = st.reads;
    await act(async () => { await vi.advanceTimersByTimeAsync((COMMENT_ROUTE_MAX_S + 14) * 1000); });
    expect(screen.getByText(RUNNING)).toBeTruthy();
    expect(st.reads).toBe(reads);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    expect(st.reads).toBe(reads + 1);
    expect(screen.getByText(/probably was not saved\. Press a Save button again anyway/)).toBeTruthy();
    expect(toRep().disabled).toBe(false);
    expect(st.posts).toHaveLength(1);
  });
});

// Review round 47: the routes export no maxDuration was the old assumption (10 s); they export 60 now, and the comment
// route runs the tagged agents after its insert. Each route file is read, so the screen's window cannot drift from it.
describe("the comment and reply routes' maxDuration is COMMENT_ROUTE_MAX_S", () => {
  it.each(["comment", "reply"])("pitch-recordings/%s exports it", (name) => {
    const route = readFileSync(`src/app/api/coach/sales-session/pitch-recordings/${name}/route.ts`, "utf8");
    expect(Number(route.match(/^export const maxDuration = (\d+);/m)?.[1])).toBe(COMMENT_ROUTE_MAX_S);
  });
  it("a read 30 s after the press still holds the words (the old 10 s window freed them)", async () => {
    const st = stub([], [[]]);
    fireEvent.change(await screen.findByPlaceholderText("What should the rep hear here?"), { target: { value: "Ask about budget" } });
    fireEvent.click(toRep());
    const line = (await screen.findByText(RUNNING)).closest("[role=status]") as HTMLElement;
    expect(line.textContent).toContain("wait up to about a minute and a quarter from the press");
    clock += 30_000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(screen.queryByText(/again anyway/)).toBeNull();
    expect(toRep().disabled).toBe(true);
    expect(st.posts).toHaveLength(1);
  });
  it("a reply read 30 s after the press still holds Send reply (the old 10 s window freed it)", async () => {
    const st = stub([mine("Slow down here")], [[mine("Slow down here")]]);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Thanks" } });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    const line = (await screen.findByText(REPLY_RUNNING)).closest("[role=status]") as HTMLElement;
    expect(line.textContent).toContain("waits up to about a minute and a quarter from the press");
    clock += 30_000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(screen.queryByText(/again anyway/)).toBeNull();
    expect((screen.getByRole("button", { name: /Send reply/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(st.posts).toEqual(["Thanks"]);
  });
});

describe("(c) a reply whose answer was lost, read inside the route's time", () => {
  it("holds Send reply behind a status line and a Check again that only reads; after the time it offers again anyway", async () => {
    const st = stub([mine("Slow down here")], [[mine("Slow down here")]]);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    const box = screen.getByLabelText("Reply") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Thanks" } });
    const watch = watchAgainAnyway();
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    const line = (await screen.findByText(REPLY_RUNNING)).closest("[role=status]") as HTMLElement;
    expect(line).toBeTruthy();
    watch.stop();
    expect(watch.seen.any).toBe(false);
    const send = () => screen.getByRole("button", { name: /Send reply/ }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);
    expect(send().textContent).toBe("Send reply");
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    await within(line).findByText(/Nothing new yet\./);
    expect(send().disabled).toBe(true);
    clock += (COMMENT_ROUTE_MAX_S + 16) * 1000;
    fireEvent.click(within(line).getByRole("button", { name: "Check again" }));
    expect((await screen.findByText(/probably was not sent\. Press Send reply again anyway/)).getAttribute("role")).toBe("alert");
    expect(send().disabled).toBe(false);
    expect(send().textContent).toBe("Send reply again anyway");
    expect(box.value).toBe("Thanks");
    expect(st.posts).toEqual(["Thanks"]);
  });
});
