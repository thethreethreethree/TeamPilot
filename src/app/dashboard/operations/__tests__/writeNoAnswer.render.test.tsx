// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";

/**
 * The task board's writes when the answer is lost (sweep 2026-12-26). An edit or a delete sets the task to a state, so
 * the line says it may or may not have saved and doing it again is safe. A create makes a new task each time, so the
 * board is read again first: found → done; read and absent → Create again anyway; the read failed → Create waits
 * behind a Try again that only reads.
 */
type T = { id: string; title: string; status: string; priority: string; gateCleared: boolean };
const board = vi.hoisted(() => ({ reads: [] as Array<{ tasks: T[]; mode: string }>, calls: 0 }));
vi.mock("@/lib/supabase/client", () => ({ supabaseEnabled: true, createClient: () => ({}) }));
vi.mock("@/lib/data/tasks", () => ({
  fetchTasks: async () => {
    board.calls += 1;
    return board.reads.length > 1 ? board.reads.shift()! : board.reads[0];
  },
}));
vi.mock("@/lib/data/team", () => ({ fetchTeam: async () => ({ members: [] }) }));
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/ExportMenu", () => ({ default: () => null }));
vi.mock("@/components/ui/usePromptDialog", () => ({ useConfirmDialog: () => [async () => true, null] }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn() }) }));

import OperationsPage from "../page";

const OLD: T = { id: "t-old", title: "Old task", status: "To Do", priority: "Medium", gateCleared: true };
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const writes: Array<{ method: string; body: unknown }> = [];

beforeEach(() => {
  board.reads = [{ tasks: [OLD], mode: "live-data" }];
  board.calls = 0;
  writes.length = 0;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubWrite(answer: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    writes.push({ method: String(init?.method), body: init?.body ? JSON.parse(String(init.body)) : null });
    return answer();
  }));
}

async function openAndCreate(title: string) {
  render(<OperationsPage />);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: /New task/ }));
  fireEvent.change(screen.getByLabelText(/Title/), { target: { value: title } });
  fireEvent.click(screen.getByRole("button", { name: /Create task/ }));
  await settle();
}

const CREATE_UNREAD =
  "The server did not answer, so the task may have been created, and the board could not be read. Use Try again to read it before creating it again, so it is not created twice.";

describe("task board: a create with no answer", () => {
  it("the board read again shows it: the form closes and says it was created", async () => {
    stubWrite(async () => { throw new TypeError("Failed to fetch"); });
    board.reads = [{ tasks: [OLD], mode: "live-data" }, { tasks: [OLD, { ...OLD, id: "t-new", title: "Call the bank" }], mode: "live-data" }];
    await openAndCreate("Call the bank");
    expect(screen.getByRole("status").textContent).toBe("The server did not answer, but “Call the bank” was created: it is on the board.");
    expect(screen.queryByLabelText(/Title/)).toBeNull();
    expect(writes.filter((w) => w.method === "POST")).toHaveLength(1);
  });

  it("read and absent: says so, and Create again anyway sends it once more", async () => {
    stubWrite(async () => new Response("<html>504</html>", { status: 504 }));
    await openAndCreate("Call the bank");
    expect(screen.getByRole("alert").textContent).toBe(
      "The server did not answer, and this task is not on the board, so it was probably not created. Press Create again anyway to create it.",
    );
    expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe("Call the bank");
    const again = screen.getByRole("button", { name: "Create again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    stubWrite(async () => new Response(JSON.stringify({ taskId: "t-2" }), { status: 200 }));
    writes.length = 0;
    fireEvent.click(again);
    await settle();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.method).toBe("POST");
  });

  it("the read fails: Create waits, Try again only reads, and a second failure says it still did not load", async () => {
    stubWrite(async () => { throw new TypeError("Failed to fetch"); });
    board.reads = [{ tasks: [OLD], mode: "live-data" }, { tasks: [], mode: "live-error" }];
    await openAndCreate("Call the bank");
    const line = screen.getByRole("alert");
    expect(line.textContent).toContain(CREATE_UNREAD);
    expect((screen.getByRole("button", { name: /Create task/ }) as HTMLButtonElement).disabled).toBe(true);
    const readsBefore = board.calls;
    writes.length = 0;
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await settle();
    expect(board.calls).toBe(readsBefore + 1);
    expect(writes).toHaveLength(0);
    expect(screen.getByRole("alert").textContent).toContain(`${CREATE_UNREAD} It still did not load.`);
    expect((screen.getByRole("button", { name: /Create task/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("task board: an edit or a delete with no answer", () => {
  it("an edit says it may or may not have saved, keeps the changes, and Save stays available", async () => {
    stubWrite(async () => { throw new TypeError("Failed to fetch"); });
    render(<OperationsPage />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Edit|Pencil/i }));
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: "Old task, renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(
      "The server did not answer, so your changes may or may not have been saved. They are still here, and saving them again is safe.",
    );
    expect((screen.getByLabelText(/Title/) as HTMLInputElement).value).toBe("Old task, renamed");
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a delete says it may or may not have been deleted, where it can be seen", async () => {
    stubWrite(async () => new Response("", { status: 502 }));
    render(<OperationsPage />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Delete/i }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("The server did not answer, so the task may or may not have been deleted. Deleting it again is safe.");
  });
});
