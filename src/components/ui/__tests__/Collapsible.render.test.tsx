// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { Collapsible } from "../Collapsible";

/** "Hide by the collapsable feature, make it collapsed by default" (founder, 2026-12-18). */
describe("Collapsible", () => {
  afterEach(cleanup);
  it("is closed on first render and mounts nothing inside until opened", () => {
    render(<Collapsible label="More tools"><p>INSIDE</p></Collapsible>);
    const b = screen.getByRole("button", { name: "More tools" });
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("INSIDE")).toBeNull();
    fireEvent.click(b);
    expect(b.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("INSIDE")).toBeTruthy();
    fireEvent.click(b);
    expect(screen.queryByText("INSIDE")).toBeNull();
  });
});
