// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

/**
 * Files cited or attached in chats say what happened when they cannot be read (2026-12-24). Before, a dropped
 * connection was an unhandled rejection: a cited file's click did nothing, and an attachment read "unavailable" as if
 * it had been removed.
 */
const toasts = vi.hoisted(() => ({ error: [] as Array<[string, string?]> }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: (t: string, d?: string) => toasts.error.push([t, d]), info: vi.fn() }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import { InlineAttachment } from "../InlineAttachment";
import { FileMentionChip } from "../FileMentionChip";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); toasts.error.length = 0; });
const FILE = { id: "f1", title: "invoice.pdf", mimeType: "application/pdf", sizeBytes: 2048, classificationLane: "classified", accessRole: "viewer", tags: [] };

describe("InlineAttachment", () => {
  it.each([
    ["no answer", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a server error", () => Promise.resolve(new Response("", { status: 500 }))],
    ["a body cut off", () => Promise.resolve(new Response("{\"file\": {", { status: 200 }))],
    ["an answer with no file", () => Promise.resolve(new Response("{}", { status: 200 }))],
  ] as Array<[string, () => Promise<Response>]>)("%s: says it could not load, with Try again", async (_l, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));
    render(<InlineAttachment mediaUrl="assets-v1://f1" fallbackTitle="invoice.pdf" />);
    await settle();
    expect(screen.getByText(/Couldn.t load this attachment \(invoice\.pdf\)/)).toBeTruthy();
    expect(screen.queryByText(/Attachment unavailable/)).toBeNull();
  });

  it.each([403, 404])("a %s says the attachment is unavailable, with no Try again", async (status) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
    render(<InlineAttachment mediaUrl="assets-v1://f1" fallbackTitle="invoice.pdf" />);
    await settle();
    expect(screen.getByText(/Attachment unavailable/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
  });

  it("Try again reads it again and shows the file", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : new Response(JSON.stringify({ file: FILE, downloadUrl: "https://files.example/f1" }), { status: 200 }))));
    render(<InlineAttachment mediaUrl="assets-v1://f1" fallbackTitle="invoice.pdf" />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.getByText("invoice.pdf")).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load this attachment/)).toBeNull();
  });
});

describe("FileMentionChip", () => {
  it("no answer says the server could not be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<FileMentionChip fileId="f1" title="invoice.pdf" />);
    fireEvent.click(screen.getByRole("button"));
    await settle();
    expect(toasts.error).toContainEqual(["Can't open file", "Couldn't reach the server. Try again."]);
  });
});
