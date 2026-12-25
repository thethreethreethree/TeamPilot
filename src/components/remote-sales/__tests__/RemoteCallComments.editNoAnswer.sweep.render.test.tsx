// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * An edit or removal of a comment that got no answer (sweep 2026-12-25). It used to say "Couldn't reach the server. Try
 * again." without looking, and a gateway error with no sentence read as a plain refusal. Now the comments are read again
 * and the line says what landed: closed when it did, "again anyway" when a read that worked shows it did not, and held
 * behind a Try again that only reads when that read failed.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
import { RemoteCallComments } from "../RemoteCallComments";

type Moment = { id: string; kind: string; atSeconds: number; label: string; detail: string; points: null; authorId: string };
const mine = (detail: string): Moment => ({ id: "c1", kind: "comment", atSeconds: 5, label: "Comment · 11/25", detail, points: null, authorId: "mgr" });
const res = (status: number, body: unknown) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

/**
 * reads: what each read of the comments after the first answers, in order (an array of moments, or "fail").
 * patch: what each PATCH does ("drop" = no answer, or a status and body).
 */
function stub(reads: Array<Moment[] | "fail">, patch: Array<"drop" | [number, unknown]>) {
  const patches: unknown[] = [];
  let n = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "PATCH") {
      patches.push(JSON.parse(init.body!));
      const p = patch[Math.min(patches.length - 1, patch.length - 1)]!;
      return p === "drop" ? Promise.reject(new TypeError("Failed to fetch")) : res(p[0], p[1]);
    }
    if (url.startsWith("/api/coach/sales-session/pitch-recordings/comment?sessionId=")) {
      const r = n === 0 ? [mine("Ask about the budget")] : reads[Math.min(n - 1, reads.length - 1)]!;
      n += 1;
      return r === "fail" ? res(500, {}) : res(200, { moments: r, viewerId: "mgr", pitchId: "p1", repId: "rep1" });
    }
    if (url === "/api/team") return res(200, { members: [] });
    return res(404, {});
  }));
  return patches;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function editTo(words: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Edit comment"), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}
const item = () => screen.getByText(/Comment · /).closest("li")!;

describe("RemoteCallComments — an edit that got no answer", () => {
  it("closes the editor when the comments read again show the change", async () => {
    const patches = stub([[mine("Ask about the budget first")]], ["drop"]);
    render(<RemoteCallComments sessionId="s1" />);
    await editTo("Ask about the budget first");
    await waitFor(() => expect(screen.queryByLabelText("Edit comment")).toBeNull());
    expect(screen.getByText("Ask about the budget first")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it("says it probably was not saved when a read that worked does not show it, and lets Save send the same words again", async () => {
    const patches = stub([[mine("Ask about the budget")]], ["drop", [200, { ok: true, changed: true }]]);
    render(<RemoteCallComments sessionId="s1" />);
    await editTo("Ask about the budget first");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The server did not answer, and the comments read again do not show this change, so it probably was not saved. Press Save again anyway to save it.");
    expect((screen.getByLabelText("Edit comment") as HTMLTextAreaElement).value).toBe("Ask about the budget first");
    const save = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toEqual({ commentId: "c1", body: "Ask about the budget first" });
  });

  it("treats a gateway error with no sentence as no answer, holds Save behind a Try again that only reads, and says a second failure", async () => {
    const patches = stub(["fail", "fail", [mine("Ask about the budget first")]], [[502, null]]);
    render(<RemoteCallComments sessionId="s1" />);
    await editTo("Ask about the budget first");
    const held = "The server did not answer, so the change may have been saved, and the comments could not be read again. Save waits until Try again reads them, so you can see whether it was.";
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toBe(held));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Edit comment") as HTMLTextAreaElement).value).toBe("Ask about the budget first");
    fireEvent.click(within(item()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toBe(held + " It still did not load."));
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(item()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByLabelText("Edit comment")).toBeNull());
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it("settles a held edit when the panel's own Try again reads the comments", async () => {
    const patches = stub(["fail", [mine("Ask about the budget first")]], ["drop"]);
    render(<RemoteCallComments sessionId="s1" />);
    await editTo("Ask about the budget first");
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toMatch(/could not be read again/));
    // The panel's line about the failed refresh has its own Try again, outside the comment.
    expect(screen.getByText(/The last refresh did not finish/)).toBeTruthy();
    const panelRetry = screen.getAllByRole("button", { name: "Try again" }).filter((b) => !item().contains(b));
    expect(panelRetry).toHaveLength(1);
    fireEvent.click(panelRetry[0]!);
    await waitFor(() => expect(screen.queryByLabelText("Edit comment")).toBeNull());
    expect(screen.queryByText(/could not be read again/)).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it("shows a refusal with a sentence as that sentence, without reading as a lost answer", async () => {
    stub([], [[409, { error: "That comment was removed." }]]);
    render(<RemoteCallComments sessionId="s1" />);
    await editTo("Ask about the budget first");
    expect((await screen.findByRole("alert")).textContent).toBe("That comment was removed.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("RemoteCallComments — a removal that got no answer", () => {
  it("takes the comment away when the comments read again no longer have it", async () => {
    const patches = stub([[]], ["drop"]);
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Ask about the budget")).toBeNull());
    expect(patches).toEqual([{ commentId: "c1", remove: true }]);
  });

  it("says it probably was not removed when the comment is still there, and lets Remove be pressed again", async () => {
    stub([[mine("Ask about the budget")]], ["drop"]);
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The server did not answer, and the comment is still there, so it probably was not removed. Press Remove again anyway to remove it.");
    expect((screen.getByRole("button", { name: "Remove" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("holds Remove when the comments could not be read again", async () => {
    stub(["fail"], ["drop"]);
    render(<RemoteCallComments sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(item()).getByRole("alert").textContent).toBe("The server did not answer, so the comment may have been removed, and the comments could not be read again. Remove waits until Try again reads them, so you can see whether it was."));
    expect((within(item()).getByRole("button", { name: "Remove" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
