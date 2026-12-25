// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MessageRow } from "../MessageRow";
import type { ChatMessage } from "@/lib/data/chats";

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

function open() {
  const onEdit = vi.fn(async () => ({ ok: true }));
  render(<MessageRow msg={msg} currentUserId="u1" onTogglePin={() => {}} onEdit={onEdit} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
  return screen.getByRole("textbox", { name: "Edit message" }) as HTMLTextAreaElement;
}

describe("chat message edit keeps a changed edit through one Escape", () => {
  it("an unchanged edit closes on the first Escape", () => {
    const box = open();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Edit message" })).toBeNull();
  });

  it("a changed edit is kept on the first Escape and closes on the second", () => {
    const box = open();
    fireEvent.change(box, { target: { value: "Rewritten words" } });
    fireEvent.keyDown(box, { key: "Escape" });
    const still = screen.getByRole("textbox", { name: "Edit message" }) as HTMLTextAreaElement;
    expect(still.value).toBe("Rewritten words");
    expect(screen.getByRole("status").textContent).toMatch(/Kept your edit/);
    fireEvent.keyDown(still, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Edit message" })).toBeNull();
  });

  it("typing again after the hold needs a fresh second Escape", () => {
    const box = open();
    fireEvent.change(box, { target: { value: "Rewritten" } });
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.change(box, { target: { value: "Rewritten more" } });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    expect((screen.getByRole("textbox", { name: "Edit message" }) as HTMLTextAreaElement).value).toBe("Rewritten more");
  });

  it("the Cancel button still cancels a changed edit at once", () => {
    const box = open();
    fireEvent.change(box, { target: { value: "Rewritten words" } });
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(screen.queryByRole("textbox", { name: "Edit message" })).toBeNull();
  });
});
