// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * The methodology and product editors never offer an empty box over saved text they could not read (2026-12-24). A
 * failed read showed an empty editor that looked like "nothing saved yet"; typing and saving then replaced the saved
 * text without it ever being seen.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/sales-coach/DocUploadButton", () => ({ DocUploadButton: () => null }));

import { CorpusEditor, ProductEditor } from "../CoachingSourceEditors";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe.each([
  ["methodology", CorpusEditor, "/corpus", "Couldn't load the saved methodology, so it can't be edited yet."],
  ["product details", ProductEditor, "/product", "Couldn't load the saved product details, so it can't be edited yet."],
] as const)("the %s editor", (_name, Editor, path, failedLine) => {
  it("a failed read hides the editor and says so; Try again shows the saved text", async () => {
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (String(u).endsWith(path) ? (++reads === 1 ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ content: "Lead with discovery." }))) : new Response("{}"))));
    render(<Editor />);
    await settle();
    expect(screen.getByText(failedLine)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Lead with discovery.");
  });

  it("no answer, or a cut-off answer, is said the same way", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{\"content\": \"Lead", { status: 200 })));
    render(<Editor />);
    await settle();
    expect(screen.getByText(failedLine)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<Editor />);
    await settle();
    expect(screen.getByText(failedLine)).toBeTruthy();
  });

  it("nothing saved yet still shows an empty editor to write in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ content: null }))));
    render(<Editor />);
    await settle();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  });
});
