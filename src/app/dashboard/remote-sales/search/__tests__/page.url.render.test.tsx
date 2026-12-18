// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";

/** 2026-11-25: Search opens with the filters in its URL (Team call stats links a rep's row to ?rep=…&from=…). */
vi.mock("@/lib/hooks/useCurrentUserRole", () => ({ useIsSalesCoachManager: () => true, useCurrentUserRole: () => "Member", isCompanyAdminRole: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/dashboard/remote-sales/search" }));
import SearchCallsPage from "../page";

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("Search — filters from the URL", () => {
  it("runs the URL's search first", async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?rep=11111111-1111-4111-8111-111111111111&from=2026-11-01");
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => (urls.push(u), json({ rows: [], searches: [], trackers: [], members: [], available: true }))));
    render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    const q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("rep")).toBe("11111111-1111-4111-8111-111111111111");
    expect(q.get("from")).toBe("2026-11-01");
  });
  it("with no URL filters, the plain search as before", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => (urls.push(u), json({ rows: [], searches: [], trackers: [], members: [], available: true }))));
    render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    const q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("rep")).toBeNull();
    expect(q.get("from")).toBeNull();
  });
  it("a topic share from the URL is sent with its topic; a share left without a topic isn't sent (F11.12)", async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?topic=pricing&topicShare=20");
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => (urls.push(u), json({ rows: [], searches: [], trackers: [], members: [], available: true }))));
    const { unmount } = render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    let q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("topic")).toBe("pricing");
    expect(q.get("topicShare")).toBe("20");
    unmount();
    urls.length = 0;
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?topicShare=20");
    render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("topicShare")).toBeNull();
  });
  it("C-CI-40: doesn't mention a tracker is sent with its tracker, offered beside it, and dropped without one", async () => {
    const T = "22222222-2222-4222-8222-222222222222";
    window.history.replaceState(null, "", `/dashboard/remote-sales/search?tracker=${T}&trackerMode=without`);
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((u: string) => (urls.push(u), json({ rows: [], searches: [], trackers: [{ id: T, name: "Price" }], members: [], available: true }))));
    const { unmount, findByText } = render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    let q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("tracker")).toBe(T);
    expect(q.get("trackerMode")).toBe("without");
    expect(await findByText("Calls since the tracker was added that have a transcript.")).toBeTruthy();
    unmount();
    urls.length = 0;
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?trackerMode=without");
    render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("trackerMode")).toBeNull();
  });
  it("C-CI-40: said by goes with words only; a rep's matched line (stored 'agent') reads Rep, not Unclear", async () => {
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?q=price&saidBy=rep");
    const urls: string[] = [];
    const row = { sessionId: "s1", repId: "r1", repName: "Rae", channel: "phone", callLabel: "Acme", startedAt: "2026-12-01T10:00:00Z", outcome: null, score: null, hits: [{ seq: 1, speaker: "agent", text: "our price is fair", atMs: 0 }] };
    vi.stubGlobal("fetch", vi.fn((u: string) => (urls.push(u), json({ rows: String(u).startsWith("/api/coach/remote/search?") ? [row] : [], searches: [], trackers: [], members: [], available: true }))));
    const { unmount, findByText } = render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    const q = new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]);
    expect(q.get("saidBy")).toBe("rep");
    expect((await findByText("Rep:")).textContent).toBe("Rep:");
    unmount();
    urls.length = 0;
    window.history.replaceState(null, "", "/dashboard/remote-sales/search?saidBy=rep");
    render(<SearchCallsPage />);
    await waitFor(() => expect(urls.some((u) => u.startsWith("/api/coach/remote/search?"))).toBe(true));
    expect(new URLSearchParams(urls.find((u) => u.startsWith("/api/coach/remote/search?"))!.split("?")[1]).get("saidBy")).toBeNull();
  });
});
