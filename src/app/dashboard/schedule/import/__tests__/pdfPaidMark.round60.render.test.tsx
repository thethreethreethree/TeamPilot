// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 60 (survivor M20): a staff x date PDF whose codes all map without the AI shows a proposal that holds
 * no paid reading, so it must not hold the automatic update; one whose codes needed the AI does. Marking every PDF
 * proposal as paid (setPropPaid(true)) passed every test before this one.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule/import",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/schedule/AssistantPanel", () => ({ AssistantPanel: () => null }));
import ImportPage from "../page";

beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); window.localStorage.clear(); });
const marked = () => document.querySelector('[data-unsent="result"]') !== null;

function serve(codes: string[]) {
  const proposals: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/grid-pdf/extract")) return new Response(JSON.stringify({ csv: `NAME,AUG 16\nALICE,${codes[0]}`, headerDates: ["2026-08-16"], staff: ["ALICE"], codes }), { status: 200 });
    if (url.includes("/upload/propose")) { proposals.push(String(init?.body)); return new Response(JSON.stringify({ headerCells: ["AUG 16"], codes, headerDates: ["2026-08-16"], codeMap: { GY: { start: "07:00", end: "15:00" } }, notes: "" }), { status: 200 }); }
    return new Response("{}", { status: 200 });
  }));
  return proposals;
}
function upload() {
  fireEvent.change(screen.getByLabelText("Upload a schedule file"), { target: { files: [new File(["%PDF-1.4"], "sched.pdf", { type: "application/pdf" })] } });
}

describe("Schedule import: a PDF proposal is marked only when the AI read it (cross-exam round 60)", () => {
  it("every code maps without the AI: no paid reading, so not marked", async () => {
    const proposals = serve(["09:00-17:00", "OFF"]);
    render(<ImportPage />);
    upload();
    expect(await screen.findByText(/I pre-filled 2 of 2 shift-code times/)).toBeTruthy();
    expect(proposals).toHaveLength(0);
    expect(marked()).toBe(false);
  });

  it("a code the AI had to read: the proposal is paid for and saved nowhere, so marked", async () => {
    const proposals = serve(["GY"]);
    render(<ImportPage />);
    upload();
    expect(await screen.findByText(/I pre-filled 1 of 1 shift-code times/)).toBeTruthy();
    expect(proposals).toHaveLength(1);
    await waitFor(() => expect(marked()).toBe(true));
  });
});
