// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/** F22.3 (0434): split your Commit by month — filled from your deals' close dates, refused unless it adds up, shown once submitted. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const deals = [
  { id: "a", name: "Acme", repId: "me", status: "open" as const, amount: 600, closeDate: "2026-10-15" },
  { id: "b", name: "Globex", repId: "me", status: "open" as const, amount: 300, closeDate: "2026-12-20" },
];

describe("ForecastBoard month split", () => {
  it("fills from the deals' close dates, refuses a split that doesn't add up, and sends one that does", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ ok: true }));
      }
      return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
    }));
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: /Split by month/ }));
    fireEvent.click(screen.getByRole("button", { name: /Fill from my open deals/ }));
    expect((screen.getByLabelText("Oct amount") as HTMLInputElement).value).toBe("600");
    expect((screen.getByLabelText("Nov amount") as HTMLInputElement).value).toBe("0");
    expect((screen.getByLabelText("Dec amount") as HTMLInputElement).value).toBe("300");
    fireEvent.change(screen.getByLabelText("Dec amount"), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/add up to \$800, not \$900/)).toBeTruthy();
    expect(posts).toEqual([]);
    fireEvent.change(screen.getByLabelText("Dec amount"), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ kind: "submit", category: "commit", amount: 900, months: [600, 0, 300] });
  });
  it("without a split, nothing about months is sent", async () => {
    const posts: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ ok: true })); }
      return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
    }));
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).not.toHaveProperty("months");
  });
  it("a submitted split shows by month when the number is opened", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      period: "2026-Q4", viewerId: "me", targets: [],
      submissions: [{ userId: "me", period: "2026-Q4", category: "commit", amount: 900, createdAt: "2026-11-20T00:00:00Z", deals: [], months: [600, 0, 300] }],
    }))));
    render(<ForecastBoard deals={deals} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
    fireEvent.click((await screen.findAllByRole("button", { name: /900/ }))[0]!);
    expect(screen.getByText(/By month: Oct \$600 · Nov \$0 · Dec \$300/)).toBeTruthy();
  });
});
