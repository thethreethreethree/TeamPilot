// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { TeamCallStats } from "../TeamCallStats";

/** C-ENAB-39 readiness benchmarking: compare with top performers or picked reps; a benchmark row; each other rep's
 *  difference in the stat's unit; the choice is kept; too few scored calls is said. */
const json = (body: unknown, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const A = (o: object) => ({ calls: 0, talkRatioTime: null, longestRepMonologueMs: null, longestCustomerStoryMs: null, interactivity: null, patienceMs: null, repQuestionsPerHour: null, ...o });
const reps = [
  { repId: "a", name: "Ana", ...A({ calls: 4, talkRatioTime: 0.45, patienceMs: 1200 }) },
  { repId: "n", name: "Nia", ...A({ calls: 2, talkRatioTime: 0.7, patienceMs: 500 }) },
];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});
function serve(bench: Record<string, unknown>) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn((u: string) => {
    urls.push(u);
    return json(u.includes("bench=") ? { days: 30, team: A({ calls: 6 }), reps, ...bench } : { days: 30, team: A({ calls: 6 }), reps, benchmark: null, benchmarkReps: [], benchmarkRule: null });
  }));
  return urls;
}

describe("TeamCallStats — readiness benchmark", () => {
  it("top performers: a benchmark row, the member marked, each other rep's difference in the stat's unit", async () => {
    const urls = serve({ benchmark: A({ calls: 4, talkRatioTime: 0.45, patienceMs: 1200 }), benchmarkReps: ["a"], benchmarkRule: "top" });
    render(<TeamCallStats />);
    await screen.findByText("Ana");
    expect(screen.queryByText("Top performers")).toBeNull();
    fireEvent.change(screen.getByLabelText("Compare with"), { target: { value: "top" } });
    await waitFor(() => expect(urls.some((u) => u.endsWith("&bench=top"))).toBe(true));
    expect(await screen.findByText("Top performers")).toBeTruthy();
    const nia = screen.getByRole("link", { name: "Nia" }).closest("tr")!;
    expect(within(nia).getByText("+25 pts")).toBeTruthy();
    expect(within(nia).getByText("−0.7 s")).toBeTruthy();
    const ana = screen.getByRole("link", { name: "Ana" }).closest("tr")!;
    expect(within(ana).getByText("Top")).toBeTruthy();
    expect(within(ana).queryByText(/pts$/)).toBeNull();
    expect(screen.getByText(/top quarter of your reps by average call score/)).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem("tcs-benchmark")!)).toEqual({ kind: "top" });
  });
  it("top performers with too few scored calls is said, with no row", async () => {
    window.localStorage.setItem("tcs-benchmark", JSON.stringify({ kind: "top" }));
    serve({ benchmark: null, benchmarkReps: [], benchmarkRule: "top" });
    render(<TeamCallStats />);
    expect(await screen.findByText(/Not enough scored calls to name top performers yet/)).toBeTruthy();
    expect(screen.queryByText("Top performers")).toBeNull();
  });
  it("reps I pick: ticking a rep asks with their id", async () => {
    const urls = serve({ benchmark: A({ calls: 4, talkRatioTime: 0.45 }), benchmarkReps: ["a"], benchmarkRule: "picked" });
    render(<TeamCallStats />);
    await screen.findByText("Ana");
    fireEvent.change(screen.getByLabelText("Compare with"), { target: { value: "picked" } });
    fireEvent.click(await screen.findByLabelText("Use Ana as a benchmark"));
    await waitFor(() => expect(urls.some((u) => u.endsWith("&bench=a"))).toBe(true));
    expect(await screen.findByText("Benchmark", { selector: "td" })).toBeTruthy();
  });
});
