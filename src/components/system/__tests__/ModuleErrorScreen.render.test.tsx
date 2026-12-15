// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { existsSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
import { ModuleErrorScreen } from "../ModuleErrorScreen";

/** A module page that throws stays inside its module (audit 2026-12-15). */
afterEach(() => cleanup());

describe("ModuleErrorScreen", () => {
  it("names the module, hides the crash text, offers Retry and the module's own home", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = vi.fn();
    const err = Object.assign(new Error("Cannot read properties of undefined (reading 'x')"), { digest: "abc123" });
    render(<ModuleErrorScreen error={err} reset={reset} moduleName="Sales Coach" homeHref="/dashboard/sales-coach" homeLabel="Sales Coach home" />);
    expect(screen.getByText("Sales Coach hit an error")).toBeTruthy();
    expect(screen.queryByText(/Cannot read properties/)).toBeNull();
    expect(screen.getByText("abc123")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Sales Coach home/ }).getAttribute("href")).toBe("/dashboard/sales-coach");
    expect(screen.queryByText(/Command Center/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
  it("each product module has its own error boundary with a way back to its home", () => {
    for (const m of ["care", "sales-coach", "remote-sales", "finance", "schedule", "chats"]) {
      expect(existsSync(join(process.cwd(), "src/app/dashboard", m, "error.tsx")), m).toBe(true);
    }
  });
});
