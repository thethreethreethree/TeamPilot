// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MAY_HAVE_GONE_THROUGH, UNSURE_TITLE } from "@/lib/http/fetchJson";

/**
 * Batch I (2026-12-24): a write whose answer is lost may have gone through. Calibration said "Your scores weren't
 * saved", a dispute said "Nothing was recorded", and a share answer read a gateway page as "Could not reach the server".
 * Each now says it may have gone through and, where there is a list, reads it again.
 */
const toastError = vi.fn();
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ error: toastError, success: vi.fn(), info: vi.fn() }) }));
import { CalibrationTool } from "../CalibrationTool";
import { ShareRequestPrompt } from "../ShareRequestPrompt";
import { PitchScorePanel } from "../PitchScorePanel";
import { AssignedCourses } from "../AssignedCourses";

const json = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const gateway = () => Promise.resolve({ ok: false, status: 504, json: () => Promise.reject(new Error("html")), text: () => Promise.resolve("<html>Gateway Timeout</html>") });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toastError.mockReset();
});

describe("calibration submit with no answer", () => {
  it("says it may have been saved and reads the queue again, never 'weren't saved'", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return gateway();
      gets += 1;
      return json(200, { report: { rows: [], pairs: 0 }, scored: 0, pool: 3, next: { sessionId: "s1", transcript: "Rep: hi" } });
    }));
    render(<CalibrationTool />);
    const buttons = await screen.findAllByRole("button");
    const submit = buttons.find((b) => /submit|score|save/i.test(b.textContent ?? ""));
    const before = gets;
    fireEvent.click(submit!);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(UNSURE_TITLE, MAY_HAVE_GONE_THROUGH));
    await waitFor(() => expect(gets).toBe(before + 1));
    expect(toastError).not.toHaveBeenCalledWith("Your scores weren't saved", expect.anything());
  });
});

describe("share answer with no answer", () => {
  it("a gateway page reads the log again and says the answer may have been recorded", async () => {
    let gets = 0;
    vi.stubGlobal("fetch", vi.fn((_u: string, init?: RequestInit) => {
      if (init?.method === "POST") return gateway();
      gets += 1;
      return json(200, { share: { shareable: false, status: "pending", requestedAt: "2026-09-20T10:00:00Z", answeredAt: null, note: null } });
    }));
    render(<ShareRequestPrompt pitchId="p1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Yes, they can hear it/i }));
    expect(await screen.findByText(MAY_HAVE_GONE_THROUGH)).toBeTruthy();
    expect(gets).toBe(2);
    expect(screen.queryByText(/Could not reach the server/)).toBeNull();
    expect(screen.queryByText(/the team can hear this one now/)).toBeNull();
  });
});

describe("dispute with no answer", () => {
  const SCORED = {
    id: "p1", repId: "rep1", sessionId: "sess1", recordedAt: "2026-09-18T16:12:00.000Z", durationS: 660, audioUrl: null,
    outcome: "sold", base: 62.4, bonus: 20, violations: 2, total: 80.4, band: "Strong", qualifying: true,
    notQualifyingReason: null, deliveryScaled: false, rubricVersion: "attfiber-v1",
    sectionPoints: [{ id: "introduction", label: "Introduction", points: 9.5, maxPoints: 12 }], elements: [], events: [], disputes: [],
  };
  it("says the dispute may have been sent, never 'Nothing was recorded'", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string, init?: RequestInit) => {
      if (u.includes("/dispute")) return Promise.reject(new TypeError("Failed to fetch"));
      if (u.includes("/pitch-recordings")) return json(200, { moments: [] });
      if (u.includes("/score-visibility")) return json(200, { settings: { door: "rep_and_managers", remote: "rep_and_managers" } });
      if (u.includes("/element-resources")) return json(200, { available: true, resources: [] });
      void init;
      return json(200, { pitch: SCORED });
    }));
    render(<PitchScorePanel sessionId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Dispute a score/i }));
    fireEvent.change(screen.getByLabelText(/What was wrong/i), { target: { value: "Wrong grade" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/ }));
    // Supervisor B2: a rep has no list of disputes to check, so the line says not to send it again rather than "check".
    expect(await screen.findByText(/may have reached your manager/)).toBeTruthy();
    expect(screen.queryByText(/Nothing was recorded/)).toBeNull();
    expect(screen.queryByText(/^Sent\./)).toBeNull();
  });
});

describe("quiz answers with no answer", () => {
  it("says they may have been checked and reads the course again, never 'Couldn't reach the server'", async () => {
    const QZ = { pass: 100, questions: [{ q: "What comes first?", choices: ["Pitch", "Discovery"] }] };
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (u === "/api/coach/remote/course-assignments/quiz") return Promise.reject(new TypeError("Failed to fetch"));
      reads += 1;
      return json(200, { available: true, assignments: [{
        id: "a1", title: "Discovery", summary: null, assignedByName: null, dueAt: "2999-01-01T00:00:00Z", done: 0, total: 1, state: "not_started",
        steps: [{ uid: "q1", title: "Check", body: "", done: false, kind: "quiz", scenarioId: null, quiz: QZ, quizResult: { tries: 0, best: null, passed: false } }],
      }] });
    }));
    render(<AssignedCourses />);
    fireEvent.click(await screen.findByText("Discovery"));
    fireEvent.click(screen.getByLabelText("Discovery"));
    const before = reads;
    fireEvent.click(screen.getByRole("button", { name: "Check answers" }));
    // 2026-12-25: the same answers stay held while the course is read again, so a second press can't count a second
    // try. Supervisor round 37: once the read shows no new try, the same answers may be sent again, but only on purpose.
    await waitFor(() => expect(reads).toBe(before + 1));
    expect(await screen.findByText(/your tries above show no new try, so these answers were probably not checked/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check answers" })).toBeNull();
    expect((screen.getByRole("button", { name: "Check answers again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/Couldn.t reach the server/)).toBeNull();
  });
});
