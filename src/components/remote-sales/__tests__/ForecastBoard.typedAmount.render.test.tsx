// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { ForecastBoard } from "../ForecastBoard";

/** A forecast amount that is no number (2026-12-15): "abc" read as 0 and submitted a $0 forecast. Now it is said. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () => {
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
    if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ ok: true })); }
    return new Response(JSON.stringify({ period: "2026-Q4", viewerId: "me", submissions: [], targets: [] }));
  }));
  render(<ForecastBoard deals={[]} people={["me"]} isManager={false} nameOf={() => null} today="2026-11-27" />);
  return posts;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("ForecastBoard typed amounts", () => {
  it("letters are said as not a number, and no $0 forecast is sent", async () => {
    const posts = mount();
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/That amount isn.t a number/)).toBeTruthy();
    await settle();
    expect(posts).toEqual([]);
  });
  it("a month that is no number is said, not counted as 0", async () => {
    const posts = mount();
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "900" } });
    fireEvent.click(screen.getByRole("button", { name: /Split by month/ }));
    fireEvent.change(screen.getByLabelText("Oct amount"), { target: { value: "900" } });
    fireEvent.change(screen.getByLabelText("Nov amount"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/One of the months isn.t a number/)).toBeTruthy();
    await settle();
    expect(posts).toEqual([]);
  });
  it("$9,000 with a sign and a comma is sent as 9000", async () => {
    const posts = mount();
    fireEvent.click((await screen.findAllByRole("button", { name: "Submit" }))[0]!);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "$9,000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ amount: 9000 });
  });
});
