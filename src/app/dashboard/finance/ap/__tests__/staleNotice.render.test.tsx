// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

/**
 * A bill approved, then the refresh after it fails: the page keeps its bills and says, in a notice that stays, that they
 * may be out of date. The toast that said so vanished after six seconds and left the bill reading "draft" with an
 * Approve button (cross-examination 2026-12-24). A good refresh clears the notice.
 */
vi.mock("@/components/layout/TopBar", () => ({ default: () => null }));
vi.mock("@/components/finance/FinanceNav", () => ({ default: () => null }));
const toastApi = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => toastApi }));
vi.mock("@/components/ui/usePromptDialog", () => ({ usePromptDialog: () => [vi.fn(), null], useConfirmDialog: () => [vi.fn(), null] }));

import ApPage from "../page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const bill = { id: "b1", vendor_id: "v1", bill_number: "INV-77", bill_date: "2026-12-01", status: "draft", total: 120, paid: 0 };

function stub(failReads: () => boolean) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return json({ ok: true });
    if (failReads()) throw new TypeError("Failed to fetch");
    if (url.includes("/ap/vendors")) return json({ vendors: [{ id: "v1", name: "Acme" }] });
    if (url.includes("/ap/bills")) return json({ bills: [bill] });
    if (url.includes("/accounts")) return json({ accounts: [{ id: "a1", code: "2000", name: "Payables", type: "liability", is_active: true }] });
    return json({});
  }));
}

describe("Accounts Payable — a refresh that fails", () => {
  it("keeps the bills and says so in a notice that stays, and a good refresh clears it", async () => {
    let fail = false;
    stub(() => fail);
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    fail = true;
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    expect(await screen.findByText(/^The last refresh did not finish\. What is shown is from the last load and may be out of date\.$/)).toBeTruthy();
    expect(screen.getByText(/INV-77/)).toBeTruthy();
    expect(toastApi.error).not.toHaveBeenCalled();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
  });

  it("Try again on the notice reads again: a second failure says so, a good read clears it (supervisor 2026-12-24)", async () => {
    let fail = false;
    stub(() => fail);
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    fail = true;
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await screen.findByText(/The last refresh did not finish/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/It still did not load\./)).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
    expect(screen.getByText(/INV-77/)).toBeTruthy();
  });

  it("a first load that fails shows the full panel with Try again, and no notice", async () => {
    stub(() => true);
    render(<ApPage />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText(/The last refresh did not finish/)).toBeNull();
  });

  it("an older Try again that lands after a newer refresh failed does not clear the notice (supervisor 2026-12-24)", async () => {
    let mode: "ok" | "fail" | "hold" = "ok";
    const held: Array<() => void> = [];
    const answer = (url: string) =>
      url.includes("/ap/vendors") ? json({ vendors: [{ id: "v1", name: "Acme" }] })
      : url.includes("/ap/bills") ? json({ bills: [bill] })
      : url.includes("/accounts") ? json({ accounts: [{ id: "a1", code: "2000", name: "Payables", type: "liability", is_active: true }] })
      : json({});
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ok: true });
      if (mode === "fail") throw new TypeError("Failed to fetch");
      if (mode === "hold") return new Promise<Response>((r) => held.push(() => r(answer(url))));
      return answer(url);
    }));
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    mode = "fail";
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await screen.findByText(/The last refresh did not finish/);
    mode = "hold";
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held.length).toBeGreaterThan(0));
    mode = "fail";
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await new Promise((r) => setTimeout(r, 20));
    held.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText(/The last refresh did not finish/)).toBeTruthy();
  });

  it("a Try again that a newer refresh overtook does not say it still did not load while that refresh runs (cross-exam 2026-12-24)", async () => {
    let mode: "ok" | "fail" | "hold" = "ok";
    const held: Array<Array<() => void>> = [];
    const answer = (url: string) =>
      url.includes("/ap/vendors") ? json({ vendors: [{ id: "v1", name: "Acme" }] })
      : url.includes("/ap/bills") ? json({ bills: [bill] })
      : url.includes("/accounts") ? json({ accounts: [{ id: "a1", code: "2000", name: "Payables", type: "liability", is_active: true }] })
      : json({});
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ok: true });
      if (mode === "fail") throw new TypeError("Failed to fetch");
      if (mode === "hold") return new Promise<Response>((r) => held[held.length - 1]!.push(() => r(answer(url))));
      return answer(url);
    }));
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    mode = "fail";
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await screen.findByText(/The last refresh did not finish/);
    mode = "hold";
    held.push([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held[0]!.length).toBeGreaterThan(0));
    held.push([]);
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(held[1]!.length).toBeGreaterThan(0));
    held[0]!.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/still did not load/)).toBeNull();
    held[1]!.forEach((go) => go());
    await waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
  });

  it("a Try again that a newer refresh overtook and that then fails does not say it still did not load either (cross-exam round 5)", async () => {
    let mode: "ok" | "fail" | "hold" = "ok";
    const held: Array<Array<{ go: () => void; fail: () => void }>> = [];
    const answer = (url: string) =>
      url.includes("/ap/vendors") ? json({ vendors: [{ id: "v1", name: "Acme" }] })
      : url.includes("/ap/bills") ? json({ bills: [bill] })
      : url.includes("/accounts") ? json({ accounts: [{ id: "a1", code: "2000", name: "Payables", type: "liability", is_active: true }] })
      : json({});
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ok: true });
      if (mode === "fail") throw new TypeError("Failed to fetch");
      if (mode === "hold") return new Promise<Response>((r, j) => held[held.length - 1]!.push({ go: () => r(answer(url)), fail: () => j(new TypeError("Failed to fetch")) }));
      return answer(url);
    }));
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    mode = "fail";
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await screen.findByText(/The last refresh did not finish/);
    mode = "hold";
    held.push([]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(held[0]!.length).toBeGreaterThan(0));
    held.push([]);
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(held[1]!.length).toBeGreaterThan(0));
    held[0]!.forEach((h) => h.fail());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/still did not load/)).toBeNull();
    held[1]!.forEach((h) => h.go());
    await waitFor(() => expect(screen.queryByText(/The last refresh did not finish/)).toBeNull());
  });

  it("a refresh the server refused in its own words says them, then that the bills may be out of date (cross-exam 2026-12-24)", async () => {
    let refuse = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ ok: true });
      if (refuse) return json({ error: "Your role no longer includes accounts payable." }, 403);
      if (url.includes("/ap/vendors")) return json({ vendors: [{ id: "v1", name: "Acme" }] });
      if (url.includes("/ap/bills")) return json({ bills: [bill] });
      if (url.includes("/accounts")) return json({ accounts: [{ id: "a1", code: "2000", name: "Payables", type: "liability", is_active: true }] });
      return json({});
    }));
    render(<ApPage />);
    expect(await screen.findByText(/INV-77/)).toBeTruthy();
    refuse = true;
    fireEvent.click(screen.getByRole("button", { name: /Approve/ }));
    expect(await screen.findByText("Your role no longer includes accounts payable. What is shown is from the last load and may be out of date.")).toBeTruthy();
    expect(screen.getByText(/INV-77/)).toBeTruthy();
  });
});
