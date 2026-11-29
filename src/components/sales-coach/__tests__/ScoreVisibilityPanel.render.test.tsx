// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

import { ScoreVisibilityPanel } from "../ScoreVisibilityPanel";

/** Who sees scores (0401): an admin picks; anyone else sees it read-only; a failed load says so (not today's rule). */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
describe("ScoreVisibilityPanel", () => {
  it("not an admin: the settings, read-only", async () => {
    answer({ settings: { door: "rep_and_managers", remote: "admins" }, canEdit: false });
    render(<ScoreVisibilityPanel />);
    const remote = (await screen.findByLabelText("Who sees Phone & video call results")) as HTMLSelectElement;
    expect(remote.value).toBe("admins");
    expect(remote.disabled).toBe(true);
    expect(screen.getByText(/Only a company admin can change it/)).toBeTruthy();
  });
  it("an admin can change it", async () => {
    answer({ settings: { door: "rep_and_managers", remote: "rep_and_managers" }, canEdit: true });
    render(<ScoreVisibilityPanel />);
    expect(((await screen.findByLabelText("Who sees In-person pitch results")) as HTMLSelectElement).disabled).toBe(false);
  });
  it("a failed load says so", async () => {
    answer({ error: "x" }, 500);
    render(<ScoreVisibilityPanel />);
    expect(await screen.findByText(/Couldn.t load this setting/)).toBeTruthy();
  });
});
