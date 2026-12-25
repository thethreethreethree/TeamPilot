// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/components/sales-coach/StartSessionPanel", () => ({ StartSessionPanel: () => null }));
vi.mock("../RemoteMacroToggle", () => ({ RemoteMacroToggle: () => null }));

import { RemoteToday } from "../RemoteToday";

/**
 * Plan my day, no answer (2026-12-25). Each save is a paid organize run and a new plan row, so a save that got no answer
 * must not stay one press from a second run. The day is read again: a new plan in the words sent means it landed.
 * Otherwise "Plan my day" stays off while the box holds the words sent, and changing them frees it.
 */
const DAY = (plan: unknown) => ({ plan, yesterday: { calls: 0, scored: 0, averageScore: null, outcomes: {} }, today: { calls: [], todos: [] } });
const OLD = { dump: "Call John at 9", items: [{ time: "9:00", what: "Call John" }], needleMovers: [], createdAt: "2026-12-25T01:00:00Z" };

const fetchMock = vi.fn();
let posts = 0;
/** reads: what each GET of the day returns, in order (the last one repeats). The POST always gets no answer. */
const serve = (reads: unknown[]) => {
  let n = 0;
  fetchMock.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (String(url).includes("/api/coach/remote/day")) {
      if (init?.method === "POST") {
        posts++;
        throw new TypeError("Failed to fetch");
      }
      const day = reads[Math.min(n++, reads.length - 1)];
      return day === "FAIL" ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => day };
    }
    return { ok: true, json: async () => ({}) };
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  posts = 0;
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

const button = () => screen.getByRole("button", { name: /plan my day/i }) as HTMLButtonElement;

describe("Plan my day with no answer", () => {
  it("today read again shows no new plan: the same words can be sent again on purpose, and changing them is a fresh plan", async () => {
    serve([DAY(null)]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    expect((await screen.findByRole("status")).textContent).toMatch(/today read again does not show a new plan in these words, so it was probably not saved\. Press Plan my day again anyway/);
    expect(button().textContent).toBe("Plan my day again anyway");
    expect(button().disabled).toBe(false);
    expect((screen.getByLabelText("Your day") as HTMLTextAreaElement).value).toBe("Call Michelle at 9");
    fireEvent.click(button());
    await waitFor(() => expect(posts).toBe(2));
    const sent = fetchMock.mock.calls.filter(([u, i]) => String(u).includes("/api/coach/remote/day") && (i as { method?: string } | undefined)?.method === "POST").map(([, i]) => JSON.parse(String((i as { body: string }).body)).dump);
    expect(sent).toEqual(["Call Michelle at 9", "Call Michelle at 9"]);
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 10" } });
    expect(button().textContent).toBe("Plan my day");
    expect(screen.queryByText(/probably not saved/)).toBeNull();
  });

  // Sweep 2026-12-25: a first plan's form closed when the read after a lost save showed some plan (another tab's, or one
  // whose words differ), hiding the words typed and the line about them.
  it("a first plan's words stay on screen when the read after a lost save shows a different plan", async () => {
    serve([DAY(null), DAY({ ...OLD, dump: "From the other tab", createdAt: "2026-12-25T05:00:00Z" })]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    expect(await screen.findByText(/probably not saved/)).toBeTruthy();
    expect((screen.getByLabelText("Your day") as HTMLTextAreaElement).value).toBe("Call Michelle at 9");
    expect(button().textContent).toBe("Plan my day again anyway");
    // Cancel shows the plan that was read.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Call John")).toBeTruthy();
  });

  it("a re-read that finds a new plan in these words means it was saved", async () => {
    serve([DAY(OLD), DAY({ ...OLD, dump: "Call Michelle at 9", items: [{ time: "9:00", what: "Call Michelle" }], createdAt: "2026-12-25T02:00:00Z" })]);
    render(<RemoteToday />);
    fireEvent.click(await screen.findByRole("button", { name: /change my plan/i }));
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    expect(await screen.findByText(/answer was lost on the way back, but your plan is below/)).toBeTruthy();
    expect(screen.getByText("Call Michelle")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /plan my day/i })).toBeNull();
  });

  it("the old plan with the same words is not taken as this save landing", async () => {
    serve([DAY(OLD)]);
    render(<RemoteToday />);
    fireEvent.click(await screen.findByRole("button", { name: /change my plan/i }));
    fireEvent.click(button());
    expect((await screen.findByRole("status")).textContent).toMatch(/probably not saved\. Press Plan my day again anyway/);
    expect(button().disabled).toBe(false);
    expect(screen.queryByText(/answer was lost on the way back/)).toBeNull();
  });

  it("a re-read that fails says so, and still holds", async () => {
    serve([DAY(null), "FAIL"]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    const line = await screen.findByText(/today could not be read again to check\. Press Try again to read it; Plan my day waits until then/);
    expect(line.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/Reload/)).toBeNull();
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("Plan my day");
    fireEvent.click(button());
    expect(posts).toBe(1);
  });

  // Sweep 2026-12-25: the held line said to reload the page, which threw away the words in the box. Try again reads
  // today in place. The page's own refresh notice also offers Try again, so the press is scoped to the held line.
  const heldLine = () => screen.getByText(/today could not be read again to check/);
  it("Try again on the held line: a read that finds the new plan releases the hold and shows it", async () => {
    const NEW = { ...OLD, dump: "Call Michelle at 9", items: [{ time: "9:00", what: "Call Michelle" }], createdAt: "2026-12-25T02:00:00Z" };
    serve([DAY(null), "FAIL", DAY(NEW)]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    await screen.findByText(/today could not be read again to check/);
    fireEvent.click(within(heldLine()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/answer was lost on the way back, but your plan is below/)).toBeTruthy();
    expect(screen.getByText("Call Michelle")).toBeTruthy();
    expect(screen.queryByText(/may have been saved/)).toBeNull();
    expect(screen.queryByRole("button", { name: /plan my day/i })).toBeNull();
    expect(posts).toBe(1);
    // The hold is gone, not only hidden with the form: Change my plan puts the same words back and Plan my day is live.
    fireEvent.click(screen.getByRole("button", { name: /change my plan/i }));
    expect(button().disabled).toBe(false);
  });

  it("Try again on the held line: a read that works without a new plan says today was read and still holds", async () => {
    serve([DAY(null), "FAIL", DAY(null)]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    await screen.findByText(/today could not be read again to check/);
    fireEvent.click(within(heldLine()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/probably not saved\. Press Plan my day again anyway/)).toBeTruthy();
    expect(button().disabled).toBe(false);
    expect(posts).toBe(1);
    expect((screen.getByLabelText("Your day") as HTMLTextAreaElement).value).toBe("Call Michelle at 9");
  });

  it("Try again on the held line: a read that fails again keeps the line, its Try again and the hold", async () => {
    serve([DAY(null), "FAIL"]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    await screen.findByText(/today could not be read again to check/);
    const gets = () => fetchMock.mock.calls.filter(([u, i]) => String(u).includes("/api/coach/remote/day") && !(i as { method?: string } | undefined)?.method).length;
    const before = gets();
    fireEvent.click(within(heldLine()).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(gets()).toBe(before + 1));
    await waitFor(() => expect(within(heldLine()).getByRole("button", { name: "Try again" })).toBeTruthy());
    expect(button().disabled).toBe(true);
    expect((screen.getByLabelText("Your day") as HTMLTextAreaElement).value).toBe("Call Michelle at 9");
  });
});
