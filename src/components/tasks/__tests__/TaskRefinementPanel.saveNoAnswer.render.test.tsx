// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * Supervisor round 27 sweep. Saving a task read the answer with res.json(): a gateway page showed the parser's error and
 * the open panel invited a second save, which could make the task twice; a save whose answer was cut off showed an error
 * for a task that existed. Drafting showed the parser's error the same way.
 */
const toasts = vi.hoisted(() => ({ success: [] as string[][], error: [] as string[][] }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: (...a: string[]) => toasts.success.push(a), error: (...a: string[]) => toasts.error.push(a), info: vi.fn(), warn: vi.fn() }),
}));
vi.mock("@/components/learning/LearningHint", () => ({ LearningHint: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/components/ui/Modal", () => ({ default: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null) }));
import TaskRefinementPanel from "../TaskRefinementPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  toasts.success.length = 0;
  toasts.error.length = 0;
});

const DRAFT = { title: "Call the supplier", description: "Confirm the delivery date.", steps: ["Find the number", "Call"] };
function serve(save: () => Promise<Response>, spawn: () => Promise<Response> = async () => new Response(JSON.stringify({ task: DRAFT }), { status: 200 })) {
  const seen = { saves: 0 };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/tasks/spawn") return spawn();
    if (url === "/api/tasks") { seen.saves += 1; return save(); }
    return new Response("{}", { status: 200 });
  }));
  return seen;
}
function mount() {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(<TaskRefinementPanel open onClose={onClose} onSaved={onSaved} contextType="decision" contextPayload={{ decisionId: "d1" }} />);
  return { onClose, onSaved };
}
const saveTask = async () => fireEvent.click(await screen.findByRole("button", { name: /Save task/ }));

describe("Task panel: saving with no clear answer", () => {
  it("a gateway page says the task may have been created and keeps the panel open", async () => {
    serve(async () => new Response("<html>Gateway timeout</html>", { status: 504 }));
    const { onClose, onSaved } = mount();
    await saveTask();
    expect(await screen.findByText(/The server did not answer, so the task may have been created\. Check your tasks before saving again\./)).toBeTruthy();
    expect(screen.queryByText(/Unexpected token|JSON/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("no answer says the same", async () => {
    serve(async () => { throw new TypeError("Failed to fetch"); });
    mount();
    await saveTask();
    expect(await screen.findByText(/the task may have been created/)).toBeTruthy();
  });

  it("a save whose answer was cut off closes on the created task, not on an error", async () => {
    const seen = serve(async () => new Response('{"taskId":"t', { status: 201 }));
    const { onClose, onSaved } = mount();
    await saveTask();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toasts.success).toContainEqual(["Task created", "The answer was cut off on the way back, so open it from your tasks."]);
    expect(onSaved).not.toHaveBeenCalled();
    expect(seen.saves).toBe(1);
  });

  it("a refusal shows the route's sentence", async () => {
    serve(async () => new Response(JSON.stringify({ error: "Title is too long." }), { status: 400 }));
    mount();
    await saveTask();
    expect(await screen.findByText(/Title is too long\./)).toBeTruthy();
  });

  it("a saved task closes the panel with its id", async () => {
    serve(async () => new Response(JSON.stringify({ taskId: "t1" }), { status: 201 }));
    const { onClose, onSaved } = mount();
    await saveTask();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("t1"));
    expect(onClose).toHaveBeenCalled();
  });

  it("a draft that meets a gateway page says so in a sentence", async () => {
    serve(async () => new Response("{}", { status: 201 }), async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    mount();
    // Sweep 2026-12-26: a gateway page may come while the draft is still being written, so drafting is held, in a sentence.
    expect((await screen.findByRole("status")).textContent).toContain("The draft did not come back and may still be being written");
    expect(screen.queryByText(/Unexpected token|JSON/)).toBeNull();
  });
});
