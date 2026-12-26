// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { ReactNode } from "react";

/** A search that could not run offers Try again, which searches the same term again (sweep 2026-12-26). */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/lib/hooks/useCompany", () => ({ useCompanyName: () => "Acme" }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
import SearchPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 320)); });
const found = { files: [], chatMessages: [], supportMessages: [], salesCalls: [], accounts: [{ id: "a1", name: "Acme Holdings" }], deals: [], contacts: [] };

describe("search that could not run", () => {
  it("says so with Try again, which searches the same term and shows the results; the typed term stays", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++n === 1 ? new Response("{}", { status: 502 }) : new Response(JSON.stringify(found)))));
    render(<SearchPage />);
    const box = screen.getByRole("searchbox") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "acme" } });
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Search couldn't run just now.");
    expect(screen.queryByText(/Edit your query/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(n).toBe(2);
    expect(String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[1]?.[0])).toContain("q=acme");
    expect(screen.getByText("Acme Holdings")).toBeTruthy();
    expect(box.value).toBe("acme");
  });

  it("a second failure says it still did not load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<SearchPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "acme" } });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("It still did not load.");
  });

  it("files and messages that could not be searched get Try again too", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...found, messagesFailed: ++n === 1 }))));
    render(<SearchPage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "acme" } });
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Files and messages couldn't be searched just now.");
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await settle();
    expect(screen.queryByText(/Files and messages couldn't be searched/)).toBeNull();
  });

  it("an older search answering late never replaces a newer one", async () => {
    let releaseOld!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn((u: string) => (String(u).includes("q=old") ? new Promise<Response>((r) => { releaseOld = r; }) : Promise.resolve(new Response(JSON.stringify(found))))));
    render(<SearchPage />);
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "old" } });
    await settle();
    fireEvent.change(box, { target: { value: "new" } });
    await settle();
    releaseOld(new Response("{}", { status: 500 }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Acme Holdings")).toBeTruthy();
  });
});
