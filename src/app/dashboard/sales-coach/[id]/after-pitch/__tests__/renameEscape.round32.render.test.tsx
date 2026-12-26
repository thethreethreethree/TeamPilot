// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { stubBrowserApis } from "@/test/visual";

/**
 * Round 32: the After Pitch rename box closed on the first Escape and threw the typed name away. Now the first Escape
 * after an edit keeps it and says so; a second one cancels. A held-down (repeating) or composing Escape does nothing.
 */
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }) }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "sess-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/dashboard/sales-coach/sess-1/after-pitch",
}));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children?: ReactNode }) => <>{children}</> }));
vi.mock("@/components/experience/ExperienceModeProvider", () => ({
  useExperienceMode: () => ({ isStandard: true, isExpert: false, loaded: true }),
}));
import AfterPitchPage from "../page";

afterEach(() => { window.sessionStorage.clear(); cleanup(); vi.unstubAllGlobals(); });

const SESSION = {
  id: "sess-1", context: "in_person", clientLabel: "Door 17", audioDurationSeconds: 163, audioAssetUrl: null, territory: null,
  approach: null, offer: null, startedAt: "2026-09-20T15:02:00.000Z", endedAt: "2026-09-20T15:05:43.000Z", outcome: null, dealValue: null,
};
const SUMMARY = {
  hasSignal: true,
  narrative: { hasSignal: true, strengths: [{ point: "You opened with the street.", example: "On Maple this week." }], growthAreas: [], closing: "Attach a reason." },
  moments: [], scores: [], cueLoop: [], focus: null,
};

function serve() {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/after-pitch")) return new Response(JSON.stringify({ summary: SUMMARY, isOwner: true }), { status: 200 });
    if (url.includes("/segments")) return new Response(JSON.stringify({ segments: [] }), { status: 200 });
    if (url.endsWith("/sales-session/sess-1")) return new Response(JSON.stringify({ session: SESSION }), { status: 200 });
    return new Response("{}", { status: 200 });
  }));
}

async function openRename() {
  stubBrowserApis();
  serve();
  render(<AfterPitchPage />);
  fireEvent.click(await screen.findByRole("button", { name: "rename" }, { timeout: 8000 }));
  return screen.getByLabelText("Name this call") as HTMLInputElement;
}

describe("After Pitch rename and Escape", () => {
  it("the first Escape after an edit keeps the typed name and says so; the second cancels", async () => {
    const box = await openRename();
    fireEvent.change(box, { target: { value: "Angry customer" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect((screen.getByLabelText("Name this call") as HTMLInputElement).value).toBe("Angry customer");
    expect(screen.getByRole("status").textContent).toMatch(/Not saved yet: press Save to keep it, or Escape again to cancel it\./);
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText("Name this call")).toBeNull();
  });

  it("an Escape with nothing changed closes at once", async () => {
    const box = await openRename();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByLabelText("Name this call")).toBeNull();
  });

  it("a held-down Escape and a composing Escape do not close it", async () => {
    const box = await openRename();
    fireEvent.change(box, { target: { value: "Angry customer" } });
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.keyDown(box, { key: "Escape", repeat: true });
    fireEvent.keyDown(box, { key: "Escape", keyCode: 229 });
    expect((screen.getByLabelText("Name this call") as HTMLInputElement).value).toBe("Angry customer");
  });

  it("typing again after the kept Escape needs two Escapes again", async () => {
    const box = await openRename();
    fireEvent.change(box, { target: { value: "Angry" } });
    fireEvent.keyDown(box, { key: "Escape" });
    fireEvent.change(box, { target: { value: "Angry customer" } });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.getByLabelText("Name this call")).toBeTruthy();
  });
});
