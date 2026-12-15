import { describe, it, expect } from "vitest";
import { briefingContext, BRIEFING_MAX_TASKS, BRIEFING_MAX_PROMPT_CHARS } from "../context";
import type { Task } from "@/lib/data/tasks";

const task = (i: number, over: Partial<Task> = {}): Task => ({
  id: `t${i}`, title: `Task ${i}`, description: "d".repeat(20_000), department: null, assignee: null, assigneeUserId: null,
  status: "To Do", priority: "Medium", aiPriorityScore: 0, impactLevel: null, blockerReason: null, dueDate: null,
  gateCleared: false, gateMode: null, gateWhat: "secret gate text", gateResources: null, gateRoles: null, gateLastEditedAt: null, ...over,
});
const counts = { signalCount: 3, problemCount: 1, resolutionCount: 0, companyName: "Acme" };

describe("briefingContext", () => {
  it("a busy company's context fits under the cap the routes enforce", () => {
    const ctx = briefingContext(Array.from({ length: 600 }, (_, i) => task(i)), counts);
    expect(ctx.tasks).toHaveLength(BRIEFING_MAX_TASKS);
    expect(ctx.tasksLeftOut).toBe(600 - BRIEFING_MAX_TASKS);
    expect(JSON.stringify(ctx, null, 2).length).toBeLessThan(BRIEFING_MAX_PROMPT_CHARS);
  });
  it("open work comes first, blocked and high priority at the top; completed work last", () => {
    const ctx = briefingContext([
      task(1, { status: "Completed", priority: "Critical" }),
      task(2, { priority: "Low" }),
      task(3, { status: "Blocked", blockerReason: "vendor" }),
      task(4, { priority: "High" }),
    ], counts);
    expect(ctx.tasks.map((t) => t.title)).toEqual(["Task 3", "Task 4", "Task 2", "Task 1"]);
  });
  it("sends only the fields a question turns on, with long text cut", () => {
    const [t] = briefingContext([task(1)], counts).tasks;
    expect(Object.keys(t!).sort()).toEqual(["assignee", "blockerReason", "department", "description", "dueDate", "priority", "status", "title"]);
    expect(String(t!.description).length).toBeLessThanOrEqual(301);
  });
});
