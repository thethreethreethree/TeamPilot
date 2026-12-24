// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

/**
 * Audit 2026-12-15: the 1099 Tax year box was bound to the loaded year and read on every keystroke, so typing "2025"
 * asked for year 2, got "Invalid year." and snapped back. It now keeps the typed text and reads only a whole year.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import ContractorsPage from "../contractors/page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stub() {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    urls.push(String(u));
    const m = /year=(\d+)/.exec(String(u));
    const y = m ? Number(m[1]) : 2026;
    if (y < 2000) return { ok: false, status: 400, json: async () => ({ error: "Invalid year." }) };
    return { ok: true, status: 200, json: async () => ({ year: y, rows: [], blockers: [], vendors: [] }) };
  }));
  return urls;
}

describe("Contractors tax year box", () => {
  it("keeps partial text without reading it, then reads the whole year", async () => {
    const urls = stub();
    render(<ContractorsPage />);
    const box = (await screen.findByLabelText("Tax year")) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe("2026"));
    fireEvent.change(box, { target: { value: "2" } });
    expect(box.value).toBe("2");
    fireEvent.change(box, { target: { value: "202" } });
    expect(box.value).toBe("202");
    fireEvent.change(box, { target: { value: "2025" } });
    await waitFor(() => expect(urls.some((u) => u.endsWith("year=2025"))).toBe(true));
    expect(urls.some((u) => /year=(2|202)$/.test(u))).toBe(false);
    expect(screen.queryByText(/Invalid year/)).toBeNull();
    expect(box.value).toBe("2025");
  });

  it("starts with no year until the server answers, so the first draw matches the server render", async () => {
    let answer: (v: unknown) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise((r) => (answer = r))));
    render(<ContractorsPage />);
    // Before the answer the page says it is loading: no year of the client's clock, no $0.00 total, no box to fill.
    expect((await screen.findByRole("status")).textContent).toMatch(/Loading the 1099 worksheet/);
    expect(screen.queryByText(new RegExp(String(new Date().getFullYear())))).toBeNull();
    expect(screen.queryByText("$0.00")).toBeNull();
    expect(screen.queryByLabelText("Tax year")).toBeNull();
    answer({ ok: true, status: 200, json: async () => ({ year: 2019, rows: [], blockers: [], vendors: [] }) });
    const box = (await screen.findByLabelText("Tax year")) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe("2019"));
    expect(screen.getByText(/Reportable contractor payments · 2019/)).toBeTruthy();
  });
});

describe("Contractors year switch that does not land", () => {
  for (const [how, answer] of [
    ["refused by the server", () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "Could not load the 1099 worksheet." }) })],
    ["unreachable", () => Promise.reject(new TypeError("Failed to fetch"))],
  ] as const) {
    it(`${how}: the box goes back to the year whose rows are shown`, async () => {
      vi.stubGlobal("fetch", vi.fn((u: string) => (/year=2024/.test(String(u)) ? answer() : Promise.resolve({ ok: true, status: 200, json: async () => ({ year: 2025, rows: [], blockers: [], vendors: [] }) }))));
      render(<ContractorsPage />);
      const box = (await screen.findByLabelText("Tax year")) as HTMLInputElement;
      await waitFor(() => expect(box.value).toBe("2025"));
      fireEvent.change(box, { target: { value: "2024" } });
      await waitFor(() => expect(box.value).toBe("2025"));
      expect((await screen.findByRole("alert")).textContent).toContain("may be out of date");
    });
  }
});

describe("Contractors failure banner", () => {
  it("says its sentence once when the route answers with the same words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ error: "Could not load the 1099 worksheet." }) })));
    render(<ContractorsPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.firstElementChild?.textContent?.trim()).toBe("Could not load the 1099 worksheet.");
  });

  it("the page's own fallback (an answer with no error text) is said once too", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 502, json: async () => ({}) })));
    render(<ContractorsPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.firstElementChild?.textContent?.trim()).toBe("Could not load the 1099 worksheet.");
  });

  it("keeps a different reason after the sentence", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: "Invalid year." }) })));
    render(<ContractorsPage />);
    const alert = await screen.findByRole("alert");
    expect(alert.firstElementChild?.textContent?.trim()).toBe("Could not load the 1099 worksheet: Invalid year.");
  });

  it("Try again after a refused year switch reads the year on screen again, not the default year (2026-12-24)", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      urls.push(String(u));
      const m = /year=(\d+)/.exec(String(u));
      const y = m ? Number(m[1]) : 2026;
      if (y === 2024) return { ok: false, status: 403, json: async () => ({ error: "Only finance staff can see 2024." }) };
      return { ok: true, status: 200, json: async () => ({ year: y, rows: [], blockers: [], vendors: [] }) };
    }));
    render(<ContractorsPage />);
    const box = (await screen.findByLabelText("Tax year")) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe("2026"));
    fireEvent.change(box, { target: { value: "2025" } });
    await waitFor(() => expect(urls.some((u) => u.includes("year=2025"))).toBe(true));
    fireEvent.change(box, { target: { value: "2024" } });
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(box.value).toBe("2025"));
    const before = urls.length;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(urls.length).toBe(before + 1));
    expect(urls[urls.length - 1]).toContain("year=2025");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
