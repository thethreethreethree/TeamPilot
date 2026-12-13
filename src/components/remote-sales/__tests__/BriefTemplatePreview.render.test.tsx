// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { BriefTemplatePreview } from "../BriefTemplatePreview";

/** Trying an unsaved brief template on a call (C-AI-04): newest calls offered, answers shown with their lines, nothing saved. */
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ROWS = [
  { sessionId: "s1", repName: "Rae", callLabel: "Acme discovery", startedAt: "2026-12-10T10:00:00Z" },
  { sessionId: "s2", repName: null, callLabel: null, startedAt: "2026-12-09T10:00:00Z" },
];
function serve(preview: { status?: number; body: unknown }) {
  const calls: Array<{ url: string; body?: string }> = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
    calls.push({ url: String(u), body: init?.body as string | undefined });
    if (String(u).startsWith("/api/coach/remote/search")) return new Response(JSON.stringify({ rows: ROWS }));
    return new Response(JSON.stringify(preview.body), { status: preview.status ?? 200 });
  }));
  return calls;
}
const SECTIONS = [{ question: "What budget did they mention?", instructions: "" }];

describe("BriefTemplatePreview", () => {
  it("offers the newest calls, tries the unsaved questions on the picked one, and shows answers with their lines", async () => {
    const calls = serve({ body: { answers: [{ question: "What budget did they mention?", answer: "20k a year.", seqs: [4, 9] }] } });
    render(<BriefTemplatePreview sections={SECTIONS} />);
    const pick = (await screen.findByLabelText("Call to try it on")) as HTMLSelectElement;
    expect([...pick.options].map((o) => o.text)).toEqual([expect.stringMatching(/Acme discovery · Rae$/), expect.stringMatching(/· Call$/)]);
    fireEvent.change(pick, { target: { value: "s2" } });
    fireEvent.click(screen.getByRole("button", { name: /Try it on this call/ }));
    expect(await screen.findByText("20k a year.")).toBeTruthy();
    expect(screen.getByText("From lines 4, 9")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the call" }).getAttribute("href")).toBe("/dashboard/remote-sales/calls/s2");
    const sent = calls.find((c) => c.url === "/api/coach/remote/brief-templates/preview")!;
    expect(JSON.parse(sent.body!)).toEqual({ sessionId: "s2", sections: SECTIONS });
    expect(screen.getByText(/nothing is stored/)).toBeTruthy();
  });
  it("can't try until every question is written", async () => {
    serve({ body: {} });
    render(<BriefTemplatePreview sections={[{ question: " ", instructions: "" }]} />);
    await screen.findByLabelText("Call to try it on");
    expect((screen.getByRole("button", { name: /Try it on this call/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("suppressed and errors are said, with no answers shown", async () => {
    serve({ body: { answers: null, suppressed: true } });
    render(<BriefTemplatePreview sections={SECTIONS} />);
    fireEvent.click(await screen.findByRole("button", { name: /Try it on this call/ }));
    expect(await screen.findByText(/isn't answering on this account right now/)).toBeTruthy();
    cleanup();
    serve({ status: 409, body: { error: "This call has no transcript to try it on yet." } });
    render(<BriefTemplatePreview sections={SECTIONS} />);
    fireEvent.click(await screen.findByRole("button", { name: /Try it on this call/ }));
    await waitFor(() => expect(screen.getByText("This call has no transcript to try it on yet.")).toBeTruthy());
    expect(screen.queryByText("Open the call")).toBeNull();
  });
});
