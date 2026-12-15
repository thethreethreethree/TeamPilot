// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

/**
 * Scheduled report delivery had a route and a nightly job but no screen (audit 2026-12-15). Pinned: the section
 * offers only active members with finance access, sends the body the route's strict schema takes, lists the
 * schedules with pause and remove, and says in words why a delivery failed.
 */
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toast }));
import ReportSchedules, { scheduleRecipients } from "../ReportSchedules";

const R1 = "11111111-1111-4111-8111-111111111111";
const ANA = "22222222-2222-4222-8222-222222222222";
const BEN = "33333333-3333-4333-8333-333333333333";
const GONE = "44444444-4444-4444-8444-444444444444";
const S1 = "55555555-5555-4555-8555-555555555555";

function stub(posts: unknown[], failures: unknown = []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url === "/api/finance/reports/schedules") {
      return new Response(JSON.stringify({
        schedules: [{ id: S1, report_id: R1, recipient_id: ANA, cadence: "weekly", next_run_on: "2026-12-21", is_active: true }],
        failures,
      }), { status: 200 });
    }
    if (url === "/api/finance/roles") return new Response(JSON.stringify({ roles: [{ user_id: ANA, role: "cfo" }, { user_id: GONE, role: "viewer" }] }), { status: 200 });
    return new Response(JSON.stringify({ members: [
      { id: ANA, full_name: "Ana", status: "active" },
      { id: BEN, full_name: "Ben", status: "active" },
      { id: GONE, full_name: "Gone", status: "removed" },
    ] }), { status: 200 });
  }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toast.error.mockReset();
});

describe("scheduleRecipients", () => {
  it("keeps active members who hold a finance role", () => {
    expect(scheduleRecipients(
      [{ user_id: ANA, role: "cfo" }, { user_id: GONE, role: "viewer" }],
      [{ id: ANA, full_name: "Ana", status: "active" }, { id: BEN, full_name: "Ben", status: "active" }, { id: GONE, full_name: "Gone", status: "removed" }],
    ).map((m) => m.id)).toEqual([ANA]);
  });
});

describe("Send on a schedule", () => {
  it("lists the schedule, offers only Ana, and sends the route's body", async () => {
    const posts: unknown[] = [];
    stub(posts);
    render(<ReportSchedules reports={[{ id: R1, name: "Monthly burn" }]} />);
    expect(await screen.findByText("Every week")).toBeTruthy();
    expect(screen.getByText("2026-12-21")).toBeTruthy();
    const to = screen.getByLabelText("Recipient") as HTMLSelectElement;
    await waitFor(() => expect(Array.from(to.options).map((o) => o.textContent)).toEqual(["Pick a member", "Ana"]));
    fireEvent.change(screen.getByLabelText("Report to send"), { target: { value: R1 } });
    fireEvent.change(to, { target: { value: ANA } });
    fireEvent.change(screen.getByLabelText("First send"), { target: { value: "2027-01-04" } });
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(posts).toEqual([{ action: "schedule", reportId: R1, recipientId: ANA, cadence: "monthly", nextRunOn: "2027-01-04" }]));
  });

  it("pauses and removes with the route's bodies", async () => {
    const posts: unknown[] = [];
    stub(posts);
    render(<ReportSchedules reports={[{ id: R1, name: "Monthly burn" }]} />);
    fireEvent.click(await screen.findByLabelText("Pause Monthly burn to Ana"));
    await waitFor(() => expect(posts).toEqual([{ action: "pause", id: S1, active: false }]));
    fireEvent.click(screen.getByLabelText("Remove Monthly burn to Ana"));
    await waitFor(() => expect(posts[1]).toEqual({ action: "delete", id: S1 }));
  });

  it("says why a delivery failed, and says so when the failures could not be read", async () => {
    stub([], [{ schedule_id: S1, report_name: "Monthly burn", recipient_id: ANA, ran_at: "2026-12-14T07:00:00Z", status: "failed", detail: "No active push subscription for this recipient." }]);
    render(<ReportSchedules reports={[{ id: R1, name: "Monthly burn" }]} />);
    expect(await screen.findByText(/notifications are not turned on for them/)).toBeTruthy();
    cleanup();
    stub([], null);
    render(<ReportSchedules reports={[{ id: R1, name: "Monthly burn" }]} />);
    expect(await screen.findByText(/Could not load the deliveries that failed/)).toBeTruthy();
  });

  it("a failed member read says so instead of claiming no one has finance access", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/finance/reports/schedules") return new Response(JSON.stringify({ schedules: [], failures: [] }), { status: 200 });
      if (url === "/api/finance/roles") return new Response(JSON.stringify({ roles: [{ user_id: ANA, role: "cfo" }] }), { status: 200 });
      return new Response("<html>502</html>", { status: 502 });
    }));
    render(<ReportSchedules reports={[{ id: R1, name: "Monthly burn" }]} />);
    expect(await screen.findByText("Could not load the members")).toBeTruthy();
  });

  it("with no saved report, asks for one first", async () => {
    stub([]);
    render(<ReportSchedules reports={[]} />);
    expect(await screen.findByText(/Save a report above first/)).toBeTruthy();
  });
});
