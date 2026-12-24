// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useCompanyDayField, useCompanyToday, resetCompanyDayCache, fetchCompanyDay } from "../useCompanyDay";
import { todayIso } from "../dateRange";

const fetchMock = vi.fn();
beforeEach(() => {
  resetCompanyDayCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (today: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => ({ today }) });

describe("useCompanyDayField", () => {
  it("starts on the browser day and moves to the company day", async () => {
    fetchMock.mockResolvedValue(answer("2030-01-02"));
    const { result } = renderHook(() => useCompanyDayField());
    expect(result.current[0]).toBe(todayIso());
    await waitFor(() => expect(result.current[0]).toBe("2030-01-02"));
    expect(fetchMock).toHaveBeenCalledWith("/api/finance/today");
  });

  it("a day the person typed is not overwritten", async () => {
    let release: (v: unknown) => void = () => {};
    fetchMock.mockReturnValue(new Promise((r) => (release = r)));
    const { result } = renderHook(() => useCompanyDayField());
    act(() => result.current[1]("2025-05-05"));
    await act(async () => release(answer("2030-01-02")));
    expect(result.current[0]).toBe("2025-05-05");
  });

  it("a failed or malformed answer keeps the browser day", async () => {
    fetchMock.mockResolvedValueOnce(answer(null, false));
    const a = renderHook(() => useCompanyDayField());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(a.result.current[0]).toBe(todayIso());
    fetchMock.mockResolvedValueOnce(answer("tomorrow"));
    expect(await fetchCompanyDay()).toBeNull();
  });

  it("a failed read is not kept: the next field asks again and gets the company day", async () => {
    fetchMock.mockResolvedValueOnce(answer(null, false));
    expect(await fetchCompanyDay()).toBeNull();
    await Promise.resolve();
    fetchMock.mockResolvedValueOnce(answer("2030-01-02"));
    expect(await fetchCompanyDay()).toBe("2030-01-02");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a cleared cache asks again (sign-out clears it, so the next person gets their own company's day)", async () => {
    fetchMock.mockResolvedValueOnce(answer("2030-01-02"));
    expect(await fetchCompanyDay()).toBe("2030-01-02");
    resetCompanyDayCache();
    fetchMock.mockResolvedValueOnce(answer("2030-01-03"));
    expect(await fetchCompanyDay()).toBe("2030-01-03");
  });

  it("every field on a page shares one request", async () => {
    fetchMock.mockResolvedValue(answer("2030-01-02"));
    const a = renderHook(() => useCompanyDayField());
    const b = renderHook(() => useCompanyDayField());
    await waitFor(() => expect(b.result.current[0]).toBe("2030-01-02"));
    expect(a.result.current[0]).toBe("2030-01-02");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("useCompanyToday follows the company day once it is known", async () => {
    fetchMock.mockResolvedValue(answer("2030-01-02"));
    const { result } = renderHook(() => useCompanyToday());
    expect(result.current).toBe(todayIso());
    await waitFor(() => expect(result.current).toBe("2030-01-02"));
  });
});
