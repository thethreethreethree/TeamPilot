// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { HealthRedactionPanel } from "../HealthRedactionPanel";

/** Health-detail redaction (0404): says what's removed and what isn't; an admin can switch it; others read it; a failure says so. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
describe("HealthRedactionPanel", () => {
  it("not an admin: the state, read-only, and the limits said", async () => {
    answer({ healthDetails: false, canEdit: false });
    render(<HealthRedactionPanel />);
    expect(((await screen.findByRole("checkbox")) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Not caught: names and medical conditions/)).toBeTruthy();
  });
  it("an admin can switch it", async () => {
    answer({ healthDetails: true, canEdit: true });
    render(<HealthRedactionPanel />);
    const box = (await screen.findByRole("checkbox")) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(false);
  });
  it("a failed or malformed load says so", async () => {
    answer({});
    render(<HealthRedactionPanel />);
    expect(await screen.findByText(/Couldn.t load this setting/)).toBeTruthy();
  });
});
