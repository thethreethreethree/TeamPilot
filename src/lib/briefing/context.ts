import type { Task } from "@/lib/data/tasks";

/**
 * The daily briefing's company context: what the dashboard sends to /api/ai/briefing(/stream), and the size both
 * routes accept. One place for both (audit 2026-12-15): the non-streaming route capped the prompt at 100,000
 * characters but the streaming one, which the dashboard uses, had no cap; and the dashboard sent every task whole,
 * descriptions of up to 20,000 characters included, so a busy company's briefing grew without bound.
 *
 * Open work comes first (the briefing surfaces open questions), each task carries only the fields a question can turn
 * on, and long text is cut. A company with more open tasks than the limit still gets a briefing, from the most
 * pressing ones, and the context says how many were left out rather than pretending the list is whole.
 */
export const BRIEFING_MAX_PROMPT_CHARS = 100_000;
export const BRIEFING_MAX_TASKS = 150;
const TEXT_MAX = 300;

const cut = (v: string | null | undefined): string | null => (v ? (v.length > TEXT_MAX ? `${v.slice(0, TEXT_MAX)}…` : v) : null);
const PRIORITY_RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

export type BriefingContext = {
  tasks: Array<Record<string, unknown>>;
  tasksLeftOut: number;
  signalCount: number;
  problemCount: number;
  resolutionCount: number;
  companyName: string;
};

export function briefingContext(
  tasks: readonly Task[],
  counts: { signalCount: number; problemCount: number; resolutionCount: number; companyName: string },
): BriefingContext {
  const open = tasks.filter((t) => t.status !== "Completed");
  const done = tasks.filter((t) => t.status === "Completed");
  const byPressure = (a: Task, b: Task) =>
    (a.status === "Blocked" ? 0 : 1) - (b.status === "Blocked" ? 0 : 1) ||
    (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
    (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  const picked = [...open.sort(byPressure), ...done].slice(0, BRIEFING_MAX_TASKS);
  return {
    tasks: picked.map((t) => ({
      title: cut(t.title),
      status: t.status,
      priority: t.priority,
      department: t.department,
      assignee: t.assignee,
      dueDate: t.dueDate,
      blockerReason: cut(t.blockerReason),
      description: cut(t.description),
    })),
    tasksLeftOut: tasks.length - picked.length,
    ...counts,
  };
}
