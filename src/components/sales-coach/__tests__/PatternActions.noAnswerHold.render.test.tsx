// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { PatternActions } from "../PatternActions";
import type { PatternRow } from "@/lib/coach/patterns/readPatterns";

/**
 * Round 36: a pattern entry whose write got no answer said it may have been recorded, and left the same button live
 * with the same words, so one more press recorded the note twice in an append-only log. The words sent are now held
 * until they change (or the board's re-read shows the entry); a one-press action turns into "… again anyway".
 */
const fetchMock = vi.fn();
const onWritten = vi.fn();

const pattern = (over: Partial<PatternRow> = {}): PatternRow =>
  ({
    id: "p1",
    repId: "rep-1",
    itemId: "intro.trucks",
    itemKind: "element",
    label: "Opens with a question",
    section: "INTRODUCTION",
    firstSeen: "2026-09-14T10:00:00Z",
    missesAtDetection: 5,
    applicableAtDetection: 7,
    costPerPitch: 2.1,
    strip: [],
    coachedAt: null,
    fixedAt: null,
    repReviewed: false,
    events: [],
    verdict: { status: "new", open: true, reason: "Detected", streak: 0, comparison: null },
    daysOpen: 5,
    ...over,
  }) as PatternRow;

const el = (over: Partial<PatternRow> = {}) => (
  <PatternActions pattern={pattern(over)} isManager viewerId="mgr-1" nameByActor={{ "mgr-1": "Dana Reyes" }} onWritten={onWritten} />
);
const box = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const addNote = () => screen.getByRole("button", { name: /Add note/ }) as HTMLButtonElement;

beforeEach(() => {
  vi.clearAllMocks();
  // The board's re-read worked (sweep 2026-12-25: PatternActions branches on it).
  onWritten.mockResolvedValue(true);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PatternActions: a note with no answer", () => {
  it("a read that does not show the note: Add note again anyway sends the same words once more", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(el());
    fireEvent.change(box(), { target: { value: "Notice first." } });
    fireEvent.click(addNote());
    expect(await screen.findByText(/pattern read again does not show this, so it was probably not recorded/)).toBeTruthy();
    const again = screen.getByRole("button", { name: "Add note again anyway" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    fireEvent.click(again);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1].body)).body).toBe("Notice first.");
    fireEvent.change(box(), { target: { value: "Notice first, then the question." } });
    expect(addNote().textContent).toBe("Add note");
  });

  it("a read that failed holds Add note behind Try again; a read that then works offers again anyway", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    onWritten.mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(el());
    fireEvent.change(box(), { target: { value: "Notice first." } });
    fireEvent.click(addNote());
    const line = (await screen.findByText(/could not be read again\. The button waits until Try again reads it/)).closest("[role=alert]") as HTMLElement;
    expect(addNote().disabled).toBe(true);
    fireEvent.click(addNote());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(line.textContent).toMatch(/It still did not load\./));
    expect(addNote().disabled).toBe(true);
    fireEvent.click(within(line).getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("button", { name: "Add note again anyway" })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a one-press action whose read failed stays off", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    onWritten.mockResolvedValueOnce(false);
    render(el());
    fireEvent.click(screen.getByRole("button", { name: "Mark as coached" }));
    await screen.findByText(/“.*” may have been recorded, and the pattern could not be read again/);
    expect((screen.getByRole("button", { name: "Mark as coached" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("the board's re-read showing the note means it was recorded: the box clears and the line says saved", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { rerender } = render(el());
    fireEvent.change(box(), { target: { value: "Notice first." } });
    fireEvent.click(addNote());
    await screen.findByText(/pattern read again does not show this, so it was probably not recorded/);
    rerender(el({ events: [{ kind: "note", at: "2026-12-25T10:00:00Z", actorId: "mgr-1", body: "Notice first." }] }));
    expect(await screen.findByText("Saved. The rep can see it.")).toBeTruthy();
    expect(box().value).toBe("");
  });

  it("a one-press action turns into a deliberate second press", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(el());
    fireEvent.click(screen.getByRole("button", { name: "Mark as coached" }));
    expect(await screen.findByText(/does not show “.*”, so it was probably not recorded\. Pressing it again anyway records it\./)).toBeTruthy();
    const again = screen.getByRole("button", { name: "Mark as coached again anyway" });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });
    fireEvent.click(again);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Mark as coached" })).toBeTruthy();
  });

  it("a success keeps words typed while it saved", async () => {
    let answer: (v: unknown) => void = () => {};
    fetchMock.mockImplementation(() => new Promise((r) => (answer = r)));
    render(el());
    fireEvent.change(box(), { target: { value: "First note." } });
    fireEvent.click(addNote());
    fireEvent.change(box(), { target: { value: "A second thought." } });
    answer({ ok: true, json: async () => ({}) });
    expect(await screen.findByText("Saved. The rep can see it.")).toBeTruthy();
    expect(box().value).toBe("A second thought.");
  });

  // Cross-exam round 37, D7: one-press holds were keyed on the note box, so typing a note freed "Mark as coached".
  it("typing in the note box does not free a one-press hold", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(el());
    fireEvent.click(screen.getByRole("button", { name: "Mark as coached" }));
    await screen.findByRole("button", { name: "Mark as coached again anyway" });
    fireEvent.change(box(), { target: { value: "A new note." } });
    expect(screen.getByRole("button", { name: "Mark as coached again anyway" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark as coached" })).toBeNull();
  });

  // Cross-exam round 37: nothing failed when isHeld stopped checking the pattern.
  it("a hold on one pattern does not hold the same button on another pattern", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { rerender } = render(el());
    fireEvent.click(screen.getByRole("button", { name: "Mark as coached" }));
    await screen.findByRole("button", { name: "Mark as coached again anyway" });
    rerender(el({ id: "p2", label: "Skips the close" }));
    expect(screen.getByRole("button", { name: "Mark as coached" })).toBeTruthy();
    expect(screen.queryByText(/may have been recorded/)).toBeNull();
  });

  // Cross-exam round 37, D13: switching patterns wiped the note typed on the first one.
  it("a note typed on one pattern comes back when that pattern is opened again", () => {
    const { rerender } = render(el());
    fireEvent.change(box(), { target: { value: "Pause after the price." } });
    rerender(el({ id: "p2", label: "Skips the close" }));
    expect(box().value).toBe("");
    rerender(el());
    expect(box().value).toBe("Pause after the price.");
  });

  // Supervisor round 37, broken 1: the reason for a hold lived in the shared message line, which the next press cleared.
  it("the reason for a held note stays on screen after another action clears the message line", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(el());
    fireEvent.change(box(), { target: { value: "Notice first." } });
    fireEvent.click(addNote());
    await screen.findByText(/pattern read again does not show this, so it was probably not recorded/);
    let answer: (v: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    fireEvent.click(screen.getByRole("button", { name: "Assign Role Play drill" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/pattern read again does not show this, so it was probably not recorded/)).toBeTruthy();
    // A refusal (said before the write) replaces the message line; the held note keeps its words and its reason.
    answer({ ok: false, json: async () => ({ error: "Could not record that." }) });
    expect(await screen.findByText("Could not record that.")).toBeTruthy();
    expect(screen.getByText(/pattern read again does not show this, so it was probably not recorded/)).toBeTruthy();
    expect(addNote().textContent).toBe("Add note again anyway");
  });
});
