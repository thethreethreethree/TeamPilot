// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { MessageRow } from "../MessageRow";
import type { ChatMessage } from "@/lib/data/chats";

/**
 * Cross-exam round 31: while an edit saved, the buttons waited but the keys did not (a second ⌘Enter saved twice, an
 * Escape closed the editor so a failure had nowhere to show); Safari's input-method Escape (keyCode 229) and a held-down
 * Escape spent the hold.
 */
afterEach(cleanup);

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }),
});

const msg: ChatMessage = {
  id: "m1", topicId: "t1", authorId: "u1", authorName: "Ana",
  authorAvatarColor: null, authorAvatarInitials: null, kind: "message",
  body: "Original words", mediaUrl: null, mediaType: null, replyToId: null,
  aiAssisted: false, createdAt: new Date().toISOString(), pinned: false,
};

type Res = { ok: boolean; error?: string };
function open(onEdit: (id: string, body: string) => Promise<Res> = async () => ({ ok: true })) {
  const spy = vi.fn(onEdit);
  render(<MessageRow msg={msg} currentUserId="u1" onTogglePin={() => {}} onEdit={spy} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
  return { box: screen.getByRole("textbox", { name: "Edit message" }) as HTMLTextAreaElement, spy };
}
const editor = () => screen.queryByRole("textbox", { name: "Edit message" });

describe("message edit keys", () => {
  it("while saving, a second ⌘Enter does not save again and Escape does not close; a failure then shows with the words", async () => {
    let answer: (r: Res) => void = () => {};
    const { box, spy } = open(() => new Promise<Res>((res) => (answer = res)));
    fireEvent.change(box, { target: { value: "Rewritten words" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(editor()).not.toBeNull();
    await act(async () => answer({ ok: false, error: "Edit window closed." }));
    expect((editor() as HTMLTextAreaElement).value).toBe("Rewritten words");
    expect(screen.getByRole("alert").textContent).toBe("Edit window closed.");
  });

  it("an Escape that ends an input method's composition (keyCode 229) leaves the edit and the hold alone", () => {
    const { box } = open();
    fireEvent.change(box, { target: { value: "Rewritten" } });
    fireEvent.keyDown(box, { key: "Escape", keyCode: 229 });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(editor()).not.toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Kept your edit/);
  });

  it("a held-down Escape repeating is not the second press", () => {
    const { box } = open();
    fireEvent.change(box, { target: { value: "Rewritten" } });
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Escape", repeat: true });
    expect((editor() as HTMLTextAreaElement).value).toBe("Rewritten");
  });

  it("opening the editor again starts without the last hold", async () => {
    const { box } = open();
    fireEvent.change(box, { target: { value: "Rewritten" } });
    fireEvent.keyDown(box, { key: "Escape" });
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    });
    expect(editor()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
    const again = editor() as HTMLTextAreaElement;
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.change(again, { target: { value: "Rewritten twice" } });
    fireEvent.keyDown(again, { key: "Escape" });
    expect(editor()).not.toBeNull();
  });
});
