// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

/**
 * Audit 2026-12-15: the public home page drew three "[Name], [Role, Company]" quote cards and a "Placeholder" note
 * in front of every prospect. Quotes are drawn only when real ones exist.
 */
vi.mock("../Reveal", () => ({ Reveal: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("../CountUp", () => ({ CountUp: ({ value }: { value: number }) => <>{value}</> }));

import { Proof, QUOTES } from "../Proof";

afterEach(cleanup);

describe("landing Proof section", () => {
  it("shows no placeholder quote or placeholder note", () => {
    expect(QUOTES).toEqual([]);
    const { container } = render(<Proof />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\[Name\]|\[Role|Placeholder/);
    expect(text).toMatch(/We prove it in/);
  });
});
