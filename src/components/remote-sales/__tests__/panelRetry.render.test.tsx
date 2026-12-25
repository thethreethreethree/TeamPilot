// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * These panels said "Refresh to try again" when their read failed, so the only way back was reloading the whole page
 * (2026-12-24 sweep). Each now offers Try again, which reads again; the line goes once a read lands.
 */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => false }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { UpcomingCalls } from "../UpcomingCalls";
import { TeamUsage } from "../TeamUsage";
import { TeamCoverage } from "../TeamCoverage";
import { TeamCallStats } from "../TeamCallStats";
import { TeamActivity } from "../TeamActivity";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const counts = { signIns: 0, calls: 0, questions: 0, practice: 0, pipeline: 0 };
const stats = { calls: 0, talkRatioTime: null, longestRepMonologueMs: null, longestCustomerStoryMs: null, interactivity: null, patienceMs: null, repQuestionsPerHour: null };
const openFeed = () => {
  const box = screen.getByRole("group", { name: "Activity" }) as HTMLDetailsElement;
  box.open = true;
  fireEvent(box, new Event("toggle"));
};

describe.each([
  { name: "Upcoming calls", ui: () => <UpcomingCalls team={false} />, line: /Couldn.t load the booked calls/, body: { days: [] } },
  { name: "Team usage", ui: () => <TeamUsage />, line: /Couldn.t load team usage/, body: { rows: [], active7: 0, active30: 0, people: 0, totals7: counts, totals30: counts, capped: [] } },
  { name: "Team coverage", ui: () => <TeamCoverage />, line: /Couldn.t load what the team.s calls cover/, body: { days: 30, since: "2026-10-26T12:00:00.000Z", calls: 5, enough: true, trackers: [], topics: [] } },
  { name: "Team call stats", ui: () => <TeamCallStats />, line: /Couldn.t load team call stats/, body: { days: 30, team: stats, reps: [] } },
  { name: "Activity", ui: () => <TeamActivity />, line: /Couldn.t load the activity/, body: { items: [], capped: false }, open: true },
])("$name", ({ ui, line, body, open }) => {
  it("a failed read offers Try again, which reads again and clears the line when it lands", async () => {
    let failing = true;
    const f = vi.fn(async () => (failing ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(body))));
    vi.stubGlobal("fetch", f);
    render(ui());
    if (open) openFeed();
    await screen.findByText(line);
    const before = f.mock.calls.length;
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(line)).toBeNull());
    expect(f.mock.calls.length).toBeGreaterThan(before);
  });
});
