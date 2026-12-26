// @vitest-environment jsdom
/**
 * Cross-exam round 30, D4. The team chat's message post now reads the thread back after a failure (supervisor round 29),
 * but the SUMMARY post on the same page does not. postMessage throws for a dropped connection after the insert reached
 * the database exactly as for a refusal; the page toasts "Couldn't post summary", keeps the modal open, and
 * SummarizeModal re-enables "Post to conversation". A second press appends a second summary row to the append-only
 * chat_messages table. Same feature (a post to this thread), two behaviors on one page (A21).
 *
 * Fixed in round 30: the summary is read back like a message. The message post's own catch had no page-level test (its
 * survivors M50-M52), so it is pinned here too, with the push a found message skipped (supervisor round 30).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

const data = vi.hoisted(() => ({
  posts: [] as Array<{ kind?: string; body: string }>,
  thread: [] as Array<Record<string, unknown>>,
  // Whether the insert reached the database before the answer was lost, and whether the thread can be read back.
  inserts: true,
  readFails: false,
  succeeds: false,
  hold: null as null | Promise<void>,
}));
const toasts = vi.hoisted(() => ({ error: [] as unknown[][], success: [] as unknown[][] }));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "topic-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard/chats/topic-1",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ error: (...a: unknown[]) => toasts.error.push(a), success: (...a: unknown[]) => toasts.success.push(a), info: vi.fn(), warn: vi.fn() }),
}));
vi.mock("@/lib/hooks/useCurrentUserId", () => ({ useCurrentUserId: () => "u-me" }));
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useCurrentUserRole: () => ({ role: "member", loading: false }), isCompanyAdminRole: () => false }));
vi.mock("@/lib/coach/useCoachEnabled", () => ({ useCoachEnabled: () => ({ enabled: false }) }));
vi.mock("@/lib/coach/v5/gradeClient", () => ({ fetchTopicMessageGrades: async () => new Map(), gradeSentMessage: vi.fn() }));
vi.mock("@/lib/data/topicDecisions", () => ({ fetchTopicDecision: async () => null, openTopicDecision: vi.fn() }));
vi.mock("@/components/chats/CoachPanelV5", () => ({ CoachPanelV5: () => null }));
vi.mock("@/components/chats/AskCoachButton", () => ({ AskCoachButton: () => null }));
vi.mock("@/components/chats/InThreadDecisionDialogue", () => ({ InThreadDecisionDialogue: () => null }));
vi.mock("@/components/files/FileDropzone", () => ({ FileDropzone: () => null }));
vi.mock("@/components/tasks/TaskRefinementPanel", () => ({ default: () => null }));
vi.mock("@/lib/data/chats", async (orig) => ({
  ...((await orig()) as object),
  fetchTopic: async () => ({
    id: "topic-1", title: "Launch", description: null, status: "open", locked: false, coachEnabled: false, createdBy: "u-other",
    createdAt: "2026-12-20T10:00:00.000Z", kind: "topic",
  }),
  fetchMessages: async () => {
    if (data.readFails && data.posts.length > 0) throw new Error("read failed");
    return data.thread;
  },
  fetchParticipants: async () => [],
  postMessage: async (a: { kind?: string; body: string }) => {
    data.posts.push(a);
    if (data.hold) await data.hold;
    // The insert reached the database (or not); the answer did not come back.
    const made = msg(`m-${data.thread.length + 1}`, a.body, "u-me", a.kind ?? "message");
    if (data.inserts) data.thread = [...data.thread, made];
    if (data.succeeds) return made;
    throw new Error("TypeError: Failed to fetch");
  },
  editMessage: vi.fn(),
  reviewDurability: vi.fn(),
  togglePin: vi.fn(),
  toggleCoach: vi.fn(),
}));

function msg(id: string, body: string, authorId: string, kind = "message") {
  return {
    id, topicId: "topic-1", authorId, authorName: authorId === "u-me" ? "Me" : "Sam", authorAvatarColor: null, authorAvatarInitials: null,
    kind, body, mediaUrl: null, mediaType: null, replyToId: null, createdAt: "2026-12-20T10:0" + id.slice(-1) + ":00.000Z", editedAt: null,
    pinned: false, aiAssisted: false,
  };
}

import TeamChatTopicPage from "../page";
import { stubBrowserApis } from "@/test/visual";
import { sseSummary } from "@/test/sse";

beforeEach(() => {
  data.posts = [];
  data.thread = [msg("m-1", "Can we ship Friday?", "u-other"), msg("m-2", "Yes if QA signs off", "u-me")];
  data.inserts = true;
  data.readFails = false;
  data.succeeds = false;
  data.hold = null;
  toasts.error.length = 0;
  toasts.success.length = 0;
  // The summary streams from the route (sweep 2026-12-26: the modal reads the stream itself, for its paid-run hold).
  vi.stubGlobal("fetch", vi.fn(async (url: unknown) => (String(url) === "/api/chat/summarize" ? sseSummary("The team agreed to ship on Friday.") : new Response("{}", { status: 200 }))));
  stubBrowserApis();
});
afterEach(() => {
  // Holds are kept in this tab's sessionStorage (review round 49): each test starts with none.
  window.sessionStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
});

/** The Post button once the summary has streamed in and Post is on. */
async function readyPost() {
  const post = (await screen.findByRole("button", { name: /Post to conversation/ })) as HTMLButtonElement;
  await waitFor(() => expect(post.disabled).toBe(false));
  return post;
}

describe("D4: a summary post with no answer", () => {
  it("does not invite a second press that posts the summary twice", async () => {
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    const post = await readyPost();
    fireEvent.click(post);
    await waitFor(() => expect(data.posts.length).toBe(1));
    await waitFor(() => expect(toasts.success.length + toasts.error.length).toBeGreaterThan(0));
    // The summary IS in the thread (the insert landed). The page still offers the same button, enabled.
    const again = screen.queryByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement | null;
    if (again && !again.disabled) fireEvent.click(again);
    await new Promise((r) => setTimeout(r, 50));
    expect(data.posts.length).toBe(1);
  });

  it("found in the thread: says it posted and closes", async () => {
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    fireEvent.click(await readyPost());
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Summary posted"));
    expect(toasts.error).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Post to conversation/ })).toBeNull());
  });

  it("the thread could not be read: says it may have posted and keeps Post off", async () => {
    data.readFails = true;
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    fireEvent.click(await readyPost());
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    expect(screen.getByText(/the summary may have posted/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  // Cross-exam round 31: the thread is read again from inside the modal, so checking keeps the summary.
  it("could not be read, then Check the thread again finds it: says it posted and closes, with one post", async () => {
    data.readFails = true;
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    fireEvent.click(await readyPost());
    const check = await screen.findByRole("button", { name: "Check the thread again" });
    data.readFails = false;
    fireEvent.click(check);
    await waitFor(() => expect(toasts.success[0]?.[0]).toBe("Summary posted"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Post to conversation/ })).toBeNull());
    expect(data.posts.length).toBe(1);
  });

  it("could not be read, then Check the thread again shows it is not there: Post comes back on", async () => {
    data.readFails = true;
    data.inserts = false;
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    fireEvent.click(await readyPost());
    const check = await screen.findByRole("button", { name: "Check the thread again" });
    data.readFails = false;
    fireEvent.click(check);
    expect(await screen.findByText(/not in the thread, so it was not posted/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(toasts.success).toHaveLength(0);
  });

  it("read and not there: says it couldn't post, and Post is offered again", async () => {
    data.inserts = false;
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    fireEvent.click(await readyPost());
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Couldn't post summary"));
    await waitFor(() => expect((screen.getByRole("button", { name: /Post to conversation/ }) as HTMLButtonElement).disabled).toBe(false));
  });
});

// Sweep 2026-12-26: the summary runs when the modal opens and is never saved until posted. The page keeps its paid-run
// hold, so Discard and Summarize again while a lost run may still be going shows the held line and pays for nothing.
describe("a summary whose answer was lost", () => {
  it("opening Summarize again inside the hold asks for nothing and says why", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => {
      if (String(url) === "/api/chat/summarize") throw new TypeError("Failed to fetch");
      return new Response("{}", { status: 200 });
    }));
    const summaries = () => (vi.mocked(fetch).mock.calls as unknown[][]).filter((c) => String(c[0]) === "/api/chat/summarize");
    render(<TeamChatTopicPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Summarize/i }, { timeout: 8000 }));
    const held = await screen.findByText(/did not come back and may still be being written/);
    expect(held.getAttribute("role")).toBe("status");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Summarize/i }));
    expect(await screen.findByText(/did not come back and may still be being written/)).toBeTruthy();
    expect(summaries()).toHaveLength(1);
  });
});

describe("a message post with no answer", () => {
  const box = () => screen.getByLabelText(/Type a message/) as HTMLTextAreaElement;
  const send = async (words: string) => {
    render(<TeamChatTopicPage />);
    fireEvent.change(await screen.findByLabelText(/Type a message/, undefined, { timeout: 8000 }), { target: { value: words } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(data.posts.length).toBe(1));
  };
  const pushes = () =>
    (vi.mocked(fetch).mock.calls as unknown[][]).filter((c) => String(c[0]) === "/api/notifications/notify-message");

  it("found in the thread: not put back, no error, and the others are told", async () => {
    await send("Shipping Friday");
    await waitFor(() => expect(pushes()).toHaveLength(1));
    expect(JSON.parse(String((pushes()[0]![1] as RequestInit).body)).messageId).toBe("m-3");
    expect(toasts.error).toHaveLength(0);
    expect(box().value).toBe("");
  });

  it("read and not there: says it couldn't post and puts the words back", async () => {
    data.inserts = false;
    await send("Shipping Friday");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Couldn't post"));
    expect(box().value).toBe("Shipping Friday");
    expect(pushes()).toHaveLength(0);
  });

  it("the thread could not be read: says it may have posted, and the words come back above anything typed since", async () => {
    data.readFails = true;
    await send("Shipping Friday");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    expect(box().value).toContain("Shipping Friday");
  });

  it("text typed while it was sending is kept, with the unsent words above it", async () => {
    data.inserts = false;
    let release: () => void = () => {};
    data.hold = new Promise<void>((r) => (release = r));
    await send("Shipping Friday");
    fireEvent.change(box(), { target: { value: "and QA by Thursday" } });
    release();
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Couldn't post"));
    expect(box().value).toContain("Shipping Friday");
    expect(box().value).toContain("and QA by Thursday");
  });

  // Supervisor round 31: the words came back with Send live, one press from posting a message that may be there.
  it("the thread could not be read: Send waits until the words are changed", async () => {
    data.readFails = true;
    await send("Shipping Friday");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    const sendBtn = screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);
    expect(screen.getByText(/this message may have posted, and the thread above could not be read to check\. Send waits until Try again reads it/)).toBeTruthy();
    fireEvent.keyDown(box(), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 30));
    expect(data.posts.length).toBe(1);
    fireEvent.change(box(), { target: { value: "Shipping Friday!" } });
    expect(sendBtn.disabled).toBe(false);
    expect(screen.queryByText(/this message may have posted/)).toBeNull();
  });

  // Cross-exam round 31 survivors: the count of my earlier copies, the newest copy announced, the reply put back.
  it("my identical earlier message is not mistaken for this one: read and not new, the words come back", async () => {
    data.inserts = false;
    await send("Yes if QA signs off");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Couldn't post"));
    expect(box().value).toBe("Yes if QA signs off");
  });

  it("found among my identical earlier message: the newest copy is the one announced", async () => {
    await send("Yes if QA signs off");
    await waitFor(() => expect(pushes()).toHaveLength(1));
    expect(JSON.parse(String((pushes()[0]![1] as RequestInit).body)).messageId).toBe("m-3");
  });

  it("read and not there: a reply's target comes back with the words", async () => {
    data.inserts = false;
    render(<TeamChatTopicPage />);
    await screen.findByText("Can we ship Friday?", undefined, { timeout: 8000 });
    fireEvent.click(screen.getAllByLabelText("Reply to this message")[0]!);
    expect(await screen.findByText(/Replying to Sam/)).toBeTruthy();
    fireEvent.change(box(), { target: { value: "Friday works" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Couldn't post"));
    expect(screen.getByText(/Replying to Sam/)).toBeTruthy();
    expect(box().value).toBe("Friday works");
  });

  // Supervisor round 32, broken 3: the hold compared the whole box, so a line typed while the post was out freed it and
  // one press posted the first message again.
  it("words typed while it was out do not free the hold: Send waits until the held words are removed or changed", async () => {
    data.readFails = true;
    let release: () => void = () => {};
    data.hold = new Promise<void>((r) => (release = r));
    await send("Shipping Friday");
    fireEvent.change(box(), { target: { value: "and QA by Thursday" } });
    release();
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    expect(box().value).toBe("Shipping Friday\n\nand QA by Thursday");
    const sendBtn = screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);
    expect(screen.getByText(/The first part may have posted already, and the thread above could not be read to check\. Send waits until Try again reads it/)).toBeTruthy();
    fireEvent.keyDown(box(), { key: "Enter" });
    await new Promise((r) => setTimeout(r, 30));
    expect(data.posts.length).toBe(1);
    fireEvent.change(box(), { target: { value: "and QA by Thursday" } });
    expect(sendBtn.disabled).toBe(false);
    expect(screen.queryByText(/may have posted/)).toBeNull();
  });

  it("a later post that answers frees the held words", async () => {
    data.readFails = true;
    await send("ok");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    data.succeeds = true;
    fireEvent.change(box(), { target: { value: "QA signed off" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(data.posts.length).toBe(2));
    fireEvent.change(box(), { target: { value: "ok" } });
    expect((screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/may have posted/)).toBeNull();
  });

  // Cross-exam round 34 survivor (CHAT releaseOnLanded): a later post whose answer was lost but which the thread shows
  // did post settles the earlier doubt too, the same as a later post that answered.
  it("a later post found in the thread after a lost answer frees the held words", async () => {
    data.readFails = true;
    await send("ok");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    data.readFails = false;
    fireEvent.change(box(), { target: { value: "QA signed off" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(data.posts.length).toBe(2));
    await waitFor(() => expect(screen.getByText("QA signed off")).toBeTruthy());
    fireEvent.change(box(), { target: { value: "ok" } });
    expect((screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/may have posted/)).toBeNull();
  });

  // Sweep 2026-12-25: the held words are settled by Try again under the box, which only reads the thread.
  it("Try again under the box finds it posted: the held words leave, words typed after stay, and it says so", async () => {
    data.readFails = true;
    let release: () => void = () => {};
    data.hold = new Promise<void>((r) => (release = r));
    await send("Shipping Friday");
    fireEvent.change(box(), { target: { value: "and QA by Thursday" } });
    release();
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    data.readFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("It was posted: the thread read again shows it."));
    expect(box().value).toBe("and QA by Thursday");
    expect(screen.queryByText(/may have posted/)).toBeNull();
    expect(data.posts.length).toBe(1);
  });

  it("Try again under the box does not find it: says it was not sent and Send is free for the same words", async () => {
    data.readFails = true;
    data.inserts = false;
    await send("Shipping Friday");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    const sendBtn = screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);
    data.readFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    const notSent = await screen.findByText("The thread read again does not show your message, so it was not sent. Press Send to send it.");
    expect(notSent.getAttribute("role")).toBe("alert");
    expect(box().value).toBe("Shipping Friday");
    expect(sendBtn.disabled).toBe(false);
    expect(data.posts.length).toBe(1);
  });

  it("Try again under the box fails again: Send stays off and the line says it still did not load", async () => {
    data.readFails = true;
    await send("Shipping Friday");
    await waitFor(() => expect(toasts.error[0]?.[0]).toBe("Not sure it went through"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(/It still did not load\./)).toBeTruthy());
    expect((screen.getByRole("button", { name: /^Send/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/this message may have posted/);
    expect(box().value).toBe("Shipping Friday");
  });
});
