// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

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
  it("holds the button while the words are unchanged, and changing them frees it", async () => {
    serve([DAY(null)]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    expect((await screen.findByRole("status")).textContent).toMatch(/your plan may have been saved\. Check your plan for today, then change the words/);
    expect(button().disabled).toBe(true);
    fireEvent.click(button());
    expect(posts).toBe(1);
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 10" } });
    expect(button().disabled).toBe(false);
    expect(screen.queryByText(/may have been saved/)).toBeNull();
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
    expect((await screen.findByRole("status")).textContent).toMatch(/may have been saved\. Check your plan for today \(Cancel shows it\)/);
    expect(button().disabled).toBe(true);
  });

  it("a re-read that fails says so, and still holds", async () => {
    serve([DAY(null), "FAIL"]);
    render(<RemoteToday />);
    await screen.findByRole("button", { name: /plan my day/i });
    fireEvent.change(screen.getByLabelText("Your day"), { target: { value: "Call Michelle at 9" } });
    fireEvent.click(button());
    expect((await screen.findByRole("status")).textContent).toMatch(/today could not be read again to check/);
    expect(button().disabled).toBe(true);
  });
});
