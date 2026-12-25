// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { QuizTake } from "../AssignedCourses";

/**
 * Check answers, no answer (2026-12-25). Every check is a counted try, so answers sent with no answer back stay held:
 * "Check answers" is off while the same answers are picked. Changing an answer frees it, and the course read again
 * showing one more try means it landed.
 */
const QZ = { pass: 100, questions: [{ q: "What comes first?", choices: ["Pitch", "Discovery"] }] };
const step = (tries: number) => ({ uid: "q1", title: "Check", body: "", done: false, kind: "quiz" as const, quiz: QZ, quizResult: { tries, best: tries ? 0 : null, passed: false } });
const json = (status: number, body: unknown) =>
  Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });

let posts = 0;
const serve = (answer: "none" | "graded" | "cut") =>
  vi.stubGlobal("fetch", vi.fn(() => {
    posts += 1;
    if (answer === "cut") return json(200, {});
    return answer === "none" ? Promise.reject(new TypeError("Failed to fetch")) : json(200, { correct: 0, total: 1, passed: false, pass: 100 });
  }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  posts = 0;
});

const check = () => screen.getByRole("button", { name: /check answers|checking/i }) as HTMLButtonElement;
const HELD = /your answers may have been checked and counted as a try/;

describe("QuizTake with no answer", () => {
  it("holds the same answers, and changing one frees the button", async () => {
    serve("none");
    const onChanged = vi.fn();
    render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={onChanged} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    expect(await screen.findByText(HELD)).toBeTruthy();
    // While the read is out the line says so; it never asks for a changed answer (sweep 2026-12-25).
    expect(screen.getByText(HELD).textContent).toMatch(/Your tries are being read again; Check answers waits until they are\.$/);
    expect(screen.getByText(HELD).textContent).not.toMatch(/change an answer/);
    expect(onChanged).toHaveBeenCalled();
    expect(check().disabled).toBe(true);
    fireEvent.click(check());
    expect(posts).toBe(1);
    fireEvent.click(screen.getByLabelText("Discovery"));
    expect(check().disabled).toBe(false);
    expect(screen.queryByText(HELD)).toBeNull();
  });

  it("the course read again with one more try means it landed: the hold lifts and says so", async () => {
    serve("none");
    const { rerender } = render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    await screen.findByText(HELD);
    rerender(<QuizTake assignmentId="a1" step={step(1)} onPassed={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByText(/Checked\. The answer was lost on the way back, but the try is counted above\./)).toBeTruthy();
    expect(screen.queryByText(HELD)).toBeNull();
    expect(check().disabled).toBe(false);
  });

  it("a graded answer releases an earlier hold", async () => {
    serve("none");
    render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    await screen.findByText(HELD);
    serve("graded");
    fireEvent.click(screen.getByLabelText("Discovery"));
    fireEvent.click(check());
    expect(await screen.findByText(/0 of 1 right/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Pitch"));
    expect(screen.queryByText(HELD)).toBeNull();
    expect(check().disabled).toBe(false);
  });

  // Cross-exam round 37, D4: a 200 whose body was cut off showed "(NaN%) You need undefined% to pass".
  it("a 200 with a cut-off body is held like a lost answer and reads the course again", async () => {
    serve("cut");
    const onChanged = vi.fn();
    render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={onChanged} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    expect(await screen.findByText(HELD)).toBeTruthy();
    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByText(/NaN|undefined/)).toBeNull();
    expect(check().disabled).toBe(true);
  });

  // Supervisor round 37: the only way to free the button was to change an answer, which spent a counted try on a wrong one.
  it("a re-read that shows no new try offers Check answers again anyway, which sends the same answers", async () => {
    serve("none");
    render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={() => Promise.resolve([])} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    expect(await screen.findByText(/your tries above show no new try, so these answers were probably not checked/)).toBeTruthy();
    const again = screen.getByRole("button", { name: "Check answers again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(posts).toBe(2));
  });

  // Cross-exam round 39, D6: a failed re-read offered the deliberate press; now Check answers waits and Try again reads in place.
  it("a re-read that failed says so, keeps Check answers waiting, and Try again reads in place", async () => {
    serve("none");
    let reads = 0;
    render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={() => Promise.resolve(reads++ === 0 ? null : [])} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    expect(await screen.findByText(/your tries could not be read again\. Check answers waits, because pressing it again would count a second try if it went\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check answers again anyway" })).toBeNull();
    expect(check().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/your tries above show no new try, so these answers were probably not checked/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Check answers again anyway" }) as HTMLButtonElement).disabled).toBe(false);
    expect(posts).toBe(1);
  });

  // Review round 41, QZ2: a Try again read that started for one set of answers must not settle a different set sent since.
  it("a Try again read for earlier answers that lands after other answers were sent does not offer those again anyway", async () => {
    serve("none");
    // The first read fails at once; every read after it waits until the test releases it.
    const reads: Array<(v: unknown[] | null) => void> = [];
    let calls = 0;
    render(<QuizTake assignmentId="a1" step={step(0)} onPassed={vi.fn()} onChanged={() => (calls++ === 0 ? Promise.resolve(null) : new Promise<unknown[] | null>((r) => reads.push(r)))} />);
    fireEvent.click(screen.getByLabelText("Pitch"));
    fireEvent.click(check());
    await screen.findByText(/your tries could not be read again/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads.length).toBe(1));
    // Other answers sent while that read is out; they get no answer either, and their own read is out too.
    fireEvent.click(screen.getByLabelText("Discovery"));
    fireEvent.click(check());
    await waitFor(() => expect(reads.length).toBe(2));
    expect(posts).toBe(2);
    // The later answers' own read fails; then the earlier answers' read comes back showing no new try. It was asked before
    // the later answers went, so it says nothing about them: they keep waiting behind Try again.
    await act(async () => { reads[1]!(null); });
    expect(await screen.findByText(/your tries could not be read again/)).toBeTruthy();
    await act(async () => { reads[0]!([]); });
    expect(screen.queryByRole("button", { name: "Check answers again anyway" })).toBeNull();
    expect(check().disabled).toBe(true);
    expect(screen.getByText(/your tries could not be read again/)).toBeTruthy();
  });
});
