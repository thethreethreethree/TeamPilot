// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

/**
 * A comment or reply whose answer never arrived (2026-12-24) said "Could not reach the server" with the words still in
 * the box, so a second press posted it twice (and told the rep twice). Now it says it may have been saved, reads the
 * comments again, and keeps the words.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({
  useIsSalesCoachManager: () => true,
  useCurrentUserRole: () => "Member",
  isCompanyAdminRole: () => false,
}));
import { RemoteCallComments } from "../RemoteCallComments";

const READ = "/api/coach/sales-session/pitch-recordings/comment?sessionId=";
const POST = "/api/coach/sales-session/pitch-recordings/comment";
const REPLY = "/api/coach/sales-session/pitch-recordings/reply";
const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let reads = 0;
let post: () => Promise<Response>;

beforeEach(() => {
  reads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: { method?: string }) => {
      if (url.startsWith(READ)) {
        reads += 1;
        return ok({
          moments: [{ id: "c1", kind: "comment", atSeconds: 65, label: "Max", detail: "Slow down here", points: null }],
          viewerId: "mgr",
          pitchId: "p1",
          repId: "rep1",
        });
      }
      if ((url === POST || url === REPLY) && init?.method === "POST") return post();
      if (url === "/api/team") return ok({ members: [] });
      return ok({}, 500);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function writeComment() {
  render(<RemoteCallComments sessionId="s1" />);
  const box = await screen.findByPlaceholderText("What should the rep hear here?");
  fireEvent.change(box, { target: { value: "Ask about budget" } });
  return box as HTMLTextAreaElement;
}

describe("a comment whose answer never arrived", () => {
  it("says it may have been saved, reads the comments again, keeps the words", async () => {
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const box = await writeComment();
    const before = reads;
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/the comment may have been saved/)).toBeTruthy();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect(box.value).toBe("Ask about budget");
  });

  it("a gateway page with no sentence reads the same", async () => {
    post = () => Promise.resolve(new Response("<html>502</html>", { status: 502 }));
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/the comment may have been saved/)).toBeTruthy();
  });

  // The shared rule counts a timeout (408); this screen's copy did not.
  it("a timeout with no sentence reads the same", async () => {
    post = () => Promise.resolve(new Response("", { status: 408 }));
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText(/the comment may have been saved/)).toBeTruthy();
  });

  it("a saved comment whose answer was cut off clears the box and says saved", async () => {
    post = () => Promise.resolve(new Response('{"comment":', { status: 200 }));
    const box = await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText("Saved at 0:00.")).toBeTruthy();
    expect(box.value).toBe("");
  });

  it("signed out says the sign-in has ended", async () => {
    post = () => ok({ error: "Unauthorized" }, 401);
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
  });

  it("a refusal shows the route's sentence", async () => {
    post = () => ok({ error: "Keep comments to 2000 characters." }, 400);
    await writeComment();
    fireEvent.click(screen.getByRole("button", { name: /send to rep/i }));
    expect(await screen.findByText("Keep comments to 2000 characters.")).toBeTruthy();
  });
});

describe("a reply whose answer never arrived", () => {
  it("says it may have been saved, reads the thread again, keeps the words", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    post = () => Promise.reject(new TypeError("Failed to fetch"));
    const before = reads;
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/the reply may have been saved/)).toBeTruthy();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect((screen.getByLabelText("Reply") as HTMLTextAreaElement).value).toBe("Will do");
  });

  it("a gateway page with no sentence reads the same", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    post = () => Promise.resolve(new Response("<html>504</html>", { status: 504 }));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/the reply may have been saved/)).toBeTruthy();
  });

  it("a timeout on a reply reads the same", async () => {
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Will do" } });
    post = () => Promise.resolve(new Response("", { status: 408 }));
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText(/the reply may have been saved/)).toBeTruthy();
  });
});
