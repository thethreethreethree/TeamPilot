// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { InteractionStatsCard } from "../InteractionStatsCard";

afterEach(cleanup);
const w = (n: number) => Array.from({ length: n }, () => "word").join(" ");

describe("InteractionStatsCard (C-ENAB-17)", () => {
  it("a balanced, questioning practice reads green", () => {
    render(<InteractionStatsCard messages={[{ role: "rep", text: "What matters most to you?" }, { role: "prospect", text: "Price and speed of setup" }]} />);
    expect(screen.getByText("A balanced conversation.")).toBeTruthy();
    expect(screen.getByText("1").className).toContain("emerald");
    expect(screen.queryByText(/Ask in more of your turns/)).toBeNull();
  });
  it("a monologue with no questions says what to try", () => {
    render(<InteractionStatsCard messages={[{ role: "rep", text: w(90) }, { role: "prospect", text: "ok" }]} />);
    expect(screen.getByText(/You did most of the talking/)).toBeTruthy();
    expect(screen.getByText(/Ask in more of your turns/)).toBeTruthy();
    expect(screen.getByText(/One turn ran 90 words/)).toBeTruthy();
  });
  it("shows nothing before the rep has spoken", () => {
    const { container } = render(<InteractionStatsCard messages={[{ role: "prospect", text: "Hello?" }]} />);
    expect(container.innerHTML).toBe("");
  });
});
