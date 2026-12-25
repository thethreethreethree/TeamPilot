// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Course quizzes (0473; Gong C-ENAB-22). Pinned:
 *   · the manager writes a quiz step — questions, choices, the right one marked, a pass mark — and Save stays off until
 *     every question has its right choice; what's sent carries the quiz and its answers;
 *   · the manager's progress table shows each rep's quiz result; a quiz whose answers didn't save is flagged;
 *   · a rep answers every question before Check answers opens; a miss says the score and marks the wrong question (not
 *     the right choice), a pass moves on to the next step.
 */
import { AssignedCourses } from "../AssignedCourses";
import { CourseManager } from "../CourseManager";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});
const ok = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const QZ = { pass: 100, questions: [{ q: "What comes first?", choices: ["Pitch", "Discovery"] }, { q: "Ask open questions?", choices: ["Yes", "No"] }] };

describe("CourseManager — quiz", () => {
  it("writes a quiz and sends it with its answers; Save waits for the right choices", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return ok({ id: "k1", version: 1 });
      }
      if (u === "/api/coach/remote/assignable-reps") return ok({ members: [] });
      if (u.startsWith("/api/coach/remote/course-assignments")) return ok({ assignments: [] });
      if (u.startsWith("/api/coach/remote/scenarios")) return ok({ scenarios: [] });
      if (u.startsWith("/api/coach/remote/library")) return ok({ items: [] });
      return ok({ available: true, courses: [] });
    }));
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "New course" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Discovery" } });
    fireEvent.change(screen.getByLabelText("Lesson 1 title"), { target: { value: "Check" } });
    fireEvent.click(screen.getByRole("button", { name: "Quiz" }));
    fireEvent.change(screen.getByLabelText("Quiz 1, question 1"), { target: { value: "What comes first?" } });
    fireEvent.change(screen.getByLabelText("Question 1, choice 1"), { target: { value: "Pitch" } });
    fireEvent.change(screen.getByLabelText("Question 1, choice 2"), { target: { value: "Discovery" } });
    const save = () => screen.getByRole("button", { name: "Save course" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true); // no right choice marked
    expect(screen.getByText("Mark the right choice.")).toBeTruthy();
    fireEvent.click(screen.getAllByLabelText("Choice 2 is right")[0]!);
    expect(save().disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Add question" }));
    expect(save().disabled).toBe(true); // a blank second question
    fireEvent.change(screen.getByLabelText("Quiz 1, question 2"), { target: { value: "Ask open questions?" } });
    fireEvent.change(screen.getByLabelText("Question 2, choice 1"), { target: { value: "Yes" } });
    fireEvent.change(screen.getByLabelText("Question 2, choice 2"), { target: { value: "yes" } });
    expect(screen.getByText("Two choices say the same thing.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Question 2, choice 2"), { target: { value: "No" } });
    fireEvent.click(screen.getAllByLabelText("Choice 1 is right")[1]!);
    fireEvent.change(screen.getByLabelText("Quiz 1 pass mark"), { target: { value: "100" } });
    fireEvent.click(save());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ title: "Discovery", steps: [{ kind: "quiz", title: "Check", quiz: QZ, answers: [1, 0] }] });
  });

  it("the progress table shows each rep's quiz result; a quiz without answers is flagged", async () => {
    vi.stubGlobal("fetch", vi.fn((u: string) => {
      if (u === "/api/coach/remote/assignable-reps") return ok({ members: [] });
      if (u.startsWith("/api/coach/remote/course-assignments")) {
        return ok({ assignments: [{ id: "a1", title: "Discovery", repName: "Rae", dueAt: "2999-01-01T00:00:00Z", done: 0, total: 1, state: "in_progress", quizzes: [{ uid: "q1", title: "Check", tries: 2, best: 50, passed: false }] }] });
      }
      return ok({ available: true, courses: [{ id: "k1", title: "Discovery", summary: null, retired: false, version: 1, steps: [{ uid: "q1", title: "Check", body: "", kind: "quiz", scenarioId: null, quiz: QZ, answers: null, keyMissing: true }] }] });
    }));
    render(<CourseManager />);
    expect(await screen.findByText("Check: not passed, best 50% (2 tries)")).toBeTruthy();
    expect(screen.getByText(/A quiz's answers didn't save, so reps can't take it yet/)).toBeTruthy();
    expect(screen.getByText(/0 lessons · 1 quiz/)).toBeTruthy();
  });
});

describe("CourseManager — draft from my material", () => {
  it("drafts into the editor (nothing saved), says what was left out, and saves through the ordinary path", async () => {
    const calls: Array<[string, string | undefined, unknown]> = [];
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") calls.push([u, init.method, JSON.parse(init.body!)]);
      if (u === "/api/coach/remote/courses/draft") {
        return ok({ draft: { title: "Discovery", summary: "Open well.", dropped: 2, steps: [
          { kind: "lesson", title: "Open", body: "Confirm the time first.", from: [1] },
          { kind: "quiz", title: "Check what you learned", body: "", quiz: { pass: 80, questions: [{ q: "First?", choices: ["Time", "Pitch"] }] }, answers: [0] },
        ] } });
      }
      if (init?.method === "POST") return ok({ id: "k1", version: 1 });
      if (u === "/api/coach/remote/assignable-reps") return ok({ members: [] });
      if (u.startsWith("/api/coach/remote/course-assignments")) return ok({ assignments: [] });
      if (u.startsWith("/api/coach/remote/scenarios")) return ok({ scenarios: [] });
      if (u.startsWith("/api/coach/remote/library")) return ok({ items: [] });
      return ok({ available: true, courses: [] });
    }));
    render(<CourseManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Draft from my material" }));
    const go = () => screen.getByRole("button", { name: "Draft course" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText("Your material"), { target: { value: "short" } });
    expect(go().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Your material"), { target: { value: "Open every call by confirming the time. ".repeat(8) } });
    fireEvent.change(screen.getByLabelText(/Focus/), { target: { value: "openings" } });
    fireEvent.click(go());
    await screen.findByText(/Drafted from your material — 2 items that didn't rest on it were left out\. Read every lesson/);
    expect(calls).toHaveLength(1); // the draft only — nothing saved yet
    expect(calls[0]![2]).toMatchObject({ topic: "openings" });
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Discovery");
    expect((screen.getByLabelText("Lesson 1 text") as HTMLTextAreaElement).value).toBe("Confirm the time first.");
    expect((screen.getAllByLabelText("Choice 1 is right")[0] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Save course" }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]![0]).toBe("/api/coach/remote/courses");
    expect(calls[1]![2]).toMatchObject({ title: "Discovery", steps: [{ kind: "lesson", body: "Confirm the time first." }, { kind: "quiz", answers: [0] }] });
    expect(JSON.stringify(calls[1]![2])).not.toContain('"from"');
  });
});

describe("AssignedCourses — quiz", () => {
  it("a miss says the score only — never which question was wrong; a pass moves to the next step", async () => {
    let passed = false;
    const sent: unknown[] = [];
    const course = () => ({
      id: "a1", title: "Discovery", summary: null, assignedByName: null, dueAt: "2999-01-01T00:00:00Z",
      done: passed ? 1 : 0, total: 2, state: passed ? "in_progress" : "not_started",
      steps: [
        { uid: "q1", title: "Check", body: "Two quick questions.", done: passed, kind: "quiz", scenarioId: null, quiz: QZ, quizResult: { tries: sent.length, best: sent.length ? 50 : null, passed } },
        { uid: "l2", title: "Next", body: "Read on.", done: false },
      ],
    });
    vi.stubGlobal("fetch", vi.fn((u: string, init?: { method?: string; body?: string }) => {
      if (u === "/api/coach/remote/course-assignments/quiz") {
        const b = JSON.parse(init!.body!) as { answers: number[] };
        sent.push(b);
        const right = [b.answers[0] === 1, b.answers[1] === 0];
        const correct = right.filter(Boolean).length;
        passed = correct === 2;
        return ok(passed ? { correct, total: 2, passed, right, pass: 100 } : { correct, total: 2, passed, pass: 100 });
      }
      return ok({ available: true, assignments: [course()] });
    }));
    render(<AssignedCourses />);
    fireEvent.click(await screen.findByText("Discovery"));
    expect(screen.getByText(/2 questions · pass at 100%/)).toBeTruthy();
    const check = () => screen.getByRole("button", { name: "Check answers" }) as HTMLButtonElement;
    fireEvent.click(screen.getByLabelText("Pitch"));
    expect(check().disabled).toBe(true); // one question unanswered
    fireEvent.click(screen.getByLabelText("Yes"));
    fireEvent.click(check());
    expect(await screen.findByText(/1 of 2 right \(50%\)\. You need 100% to pass/)).toBeTruthy();
    expect(screen.queryByText(/Not right/)).toBeNull();
    expect(sent[0]).toEqual({ assignmentId: "a1", stepUid: "q1", answers: [0, 0] });
    fireEvent.click(screen.getByLabelText("Discovery"));
    fireEvent.click(check());
    await screen.findByText("Read on.");
    expect(sent[1]).toEqual({ assignmentId: "a1", stepUid: "q1", answers: [1, 0] });
  });
});
