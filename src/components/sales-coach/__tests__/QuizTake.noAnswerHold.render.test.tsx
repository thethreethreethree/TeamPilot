// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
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
const serve = (answer: "none" | "graded") =>
  vi.stubGlobal("fetch", vi.fn(() => {
    posts += 1;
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
});
