// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { RemoteCalendar, dealLine } from "../RemoteCalendar";
import { weekStart } from "@/lib/coach/remote/calendar";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const d = new Date();
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe("RemoteCalendar (C-CI-86)", () => {
  it("dealLine: stage, amount and the company's name for the category; nothing when the deal has none", () => {
    const cats = [{ id: "commit", name: "Locked in", maps_to: "commit" as const }];
    expect(dealLine({ stage: "Demo", amount: 5000, category: { category: "commit" } }, cats)).toBe("Demo · $5,000 · Locked in");
    expect(dealLine({ stage: " ", amount: null, category: null }, cats)).toBeNull();
    expect(dealLine(null, cats)).toBeNull();
  });

  it("a held call shows In progress and its deal; a booked call shows its deal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          days: [
            {
              day: weekStart(today),
              held: [{ sessionId: "s1", repId: "u1", startedAt: new Date().toISOString(), label: null, outcome: null, prospectId: "p1", prospectName: "Acme", inProgress: true, deal: { stage: "Demo", amount: 5000, category: { category: "best_case" } } }],
              booked: [{ prospectId: "p2", repId: "u1", name: "Beta", organization: null, deal: { stage: "Proposal", amount: 1200, category: null } }],
            },
          ],
        }),
      })),
    );
    render(<RemoteCalendar scope="mine" nameOf={() => null} onOpenProspect={() => {}} />);
    expect(await screen.findByText("In progress")).toBeTruthy();
    expect(screen.getByText("Demo · $5,000 · Best case")).toBeTruthy();
    expect(screen.getByText("Proposal · $1,200")).toBeTruthy();
  });

  it("an ended call carries no In progress mark", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ days: [{ day: weekStart(today), held: [{ sessionId: "s1", repId: "u1", startedAt: new Date().toISOString(), label: "Call A", outcome: "sold", prospectId: null, prospectName: null, inProgress: false, deal: null }], booked: [] }] }),
      })),
    );
    render(<RemoteCalendar scope="mine" nameOf={() => null} onOpenProspect={() => {}} />);
    await screen.findByText(/Call A/);
    expect(screen.queryByText("In progress")).toBeNull();
  });
});
