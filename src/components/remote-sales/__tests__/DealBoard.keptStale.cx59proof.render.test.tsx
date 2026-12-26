// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DealBoard } from "../DealBoard";

// cx59: round 58 keeps the playbook panel mounted once opened, so every later open shows the first read. Before, each
// open read the playbook again; now a playbook changed meanwhile (another manager, another tab) is shown as the old one,
// with "(in use)" on the wrong button, though nothing paid or typed is in the panel.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});
const MEDDICC = { name: "MEDDICC", elements: [{ letter: "M", name: "Metrics", question: "?" }] };
const BANT = { name: "BANT", elements: [{ letter: "B", name: "Budget", question: "?" }] };
let serverHas: "bant" | "meddicc" = "bant";
let reads = 0;
function stub() {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    const url = String(u);
    if (url === "/api/coach/remote/playbooks") {
      reads += 1;
      const playbook = serverHas === "bant" ? { key: "bant", ...BANT } : { key: "meddicc", ...MEDDICC };
      return new Response(JSON.stringify({ playbook, byType: {}, builtIns: { bant: BANT, meddicc: MEDDICC } }));
    }
    if (url.includes("/ai-fields/board")) return new Response(JSON.stringify({ available: true, fields: [], cells: {} }));
    return new Response(JSON.stringify({ views: [] }));
  }));
}
const deal = { id: "a", repId: "r", name: "Alpha", status: "open" as const, stageLabel: null, amount: 100, closeDate: null, nextCallDate: null, lastCallAt: null, createdAt: "2026-12-01T00:00:00Z", nextTodo: null };
const playbookButton = () => screen.getByRole("button", { name: "Playbook" });

describe("the kept playbook panel (cx59)", () => {
  it("an open after a plain close (nothing drafted or typed) reads the playbook again", async () => {
    serverHas = "bant";
    reads = 0;
    stub();
    render(<DealBoard deals={[deal]} stages={[]} canEditStages onStagesSaved={() => {}} onOpen={() => {}} repName={null} today="2026-12-26" />);
    fireEvent.click(playbookButton());
    await screen.findByText(/Now: BANT/);
    fireEvent.click(playbookButton()); // close
    serverHas = "meddicc"; // set by another manager meanwhile
    fireEvent.click(playbookButton()); // open again
    expect(await screen.findByText(/Now: MEDDICC/, {}, { timeout: 500 })).toBeTruthy();
    expect(reads).toBe(2);
  });
});
