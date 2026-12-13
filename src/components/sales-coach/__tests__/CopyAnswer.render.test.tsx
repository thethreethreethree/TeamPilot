// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { CopyAnswer, namedPlainText } from "../CopyAnswer";

/** C-AI-61: an Ask answer copies out with its citations as names; a refused clipboard is said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CopyAnswer", () => {
  it("copies the text and says Copied", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<CopyAnswer text="Acme went quiet (Acme)." />);
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    expect(writeText).toHaveBeenCalledWith("Acme went quiet (Acme).");
    expect(await screen.findByText("Copied")).toBeTruthy();
  });
  it("a refused or missing clipboard is said", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => { throw new Error("no"); }) } });
    render(<CopyAnswer text="x" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t copy/);
    cleanup();
    vi.stubGlobal("navigator", {});
    render(<CopyAnswer text="x" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy answer" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn.t copy/);
  });
});

describe("namedPlainText", () => {
  it("names resolved markers and leaves the rest", () => {
    expect(namedPlainText("Quiet [A2], big [A1], fake [A9], deal [P1]", "A", [{ ref: 1, name: "Acme" }, { ref: 2, name: "Beta" }])).toBe("Quiet (Beta), big (Acme), fake [A9], deal [P1]");
    expect(namedPlainText("Stalling [P1]", "P", [{ ref: 1, name: "Big deal" }])).toBe("Stalling (Big deal)");
  });
});
