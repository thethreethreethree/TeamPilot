// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Cross-exam round 28. The schedule pages read a refused answer with `((await res.json().catch(() => null)) ?? {})`,
 * so a body that is the JSON literal `null` becomes {} and the refusal keeps its general line. Without the `?? {}`,
 * namingSignedOut(status, null) returns null, `.error` throws, and the outer catch tells the manager the write MAY HAVE
 * LANDED for a plain refusal. Nothing pinned this; these do (mutating the `?? {}` away fails them).
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/dashboard/schedule",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/schedule/ScheduleNav", () => ({ ScheduleNav: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }) }));
import RosterPage from "../page";
import ScheduleBuildPage from "../new/page";
import CoveragePage from "../coverage/page";
import TimeOffPage from "../timeoff/page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const nullBody = (status: number) => new Response("null", { status, headers: { "content-type": "application/json" } });

describe("a refusal whose body is JSON null (cross-exam 28)", () => {
  it("roster: says it couldn't add, never that the person may have been added", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? nullBody(400) : new Response(JSON.stringify({ employees: [] }), { status: 200 })));
    render(<RosterPage />);
    await waitFor(() => expect(screen.queryByText(/Couldn't load the roster/)).toBeNull());
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ana Lopez" } });
    fireEvent.click(screen.getByRole("button", { name: /Add staff/ }));
    expect(await screen.findByText("Couldn't add the staff member. Please try again.")).toBeTruthy();
    expect(screen.queryByText(/may have been added/)).toBeNull();
  });

  it("shift builder: says it couldn't create the shift, never that it may have been created", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/schedule/employees")) return new Response(JSON.stringify({ employees: [] }), { status: 200 });
      if (init?.method === "POST") return nullBody(400);
      return new Response("{}", { status: 200 });
    }));
    render(<ScheduleBuildPage />);
    fireEvent.change(await screen.findByLabelText("Date"), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText(/End/), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Create shift/ }));
    expect(await screen.findByText("Couldn't create the shift.")).toBeTruthy();
    expect(screen.queryByText(/may have been created/)).toBeNull();
  });

  it("coverage: adding a requirement says couldn't save, never that it may have been saved", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? nullBody(400) : new Response(JSON.stringify({ requirements: [], gaps: [] }), { status: 200 })));
    render(<CoveragePage />);
    fireEvent.change(await screen.findByLabelText("Minimum people"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^Add$/ }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy();
    expect(screen.queryByText(/may have been saved/)).toBeNull();
  });

  it("time off: a refused decision says it couldn't be recorded, never that it may have been", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/schedule/employees")) return new Response(JSON.stringify({ employees: [{ id: "e1", name: "Robin Shift", status: "active" }] }), { status: 200 });
      if (url.includes("/timeoff/evaluate")) return new Response(JSON.stringify({ verdict: { approvable: true, autoApprovable: true, violations: [], reason: "" }, resolutionsByShift: [], proposal: null }), { status: 200 });
      if (init?.method === "POST") return nullBody(400);
      return new Response(JSON.stringify({ timeOff: [] }), { status: 200 });
    }));
    const { container } = render(<TimeOffPage />);
    await screen.findByRole("option", { name: "Robin Shift" });
    fireEvent.change(screen.getByLabelText("Staff member"), { target: { value: "e1" } });
    const [first, last] = Array.from(container.querySelectorAll('input[type="date"]'));
    fireEvent.change(first!, { target: { value: "2026-12-28" } });
    fireEvent.change(last!, { target: { value: "2026-12-29" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate impact/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Approve$/ }));
    expect(await screen.findByText("Couldn't record the decision. Try again.")).toBeTruthy();
    expect(screen.queryByText(/may have been recorded/)).toBeNull();
  });
});
