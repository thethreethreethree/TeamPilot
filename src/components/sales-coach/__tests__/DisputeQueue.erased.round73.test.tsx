// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { DisputeQueue } from "../DisputeQueue";

/**
 * Supervisor round 73: a reply on an erased call's dispute was refused every time with "try again". The route now
 * answers 410; the queue reads again (which leaves that dispute out) and says in one line why the card went.
 */
const OPEN = {
  id: "d1",
  pitchId: "11111111-1111-4111-8111-111111111111",
  sessionId: "s1",
  repId: "rep1",
  actorId: "rep1",
  itemId: null,
  itemLabel: null,
  timestampS: null,
  note: "",
  filedAt: "2026-12-20T10:00:00.000Z",
  open: true,
  answer: null,
};
const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("supervisor round 73: a dispute on an erased call", () => {
  it("a 410 reply re-reads the queue, the card leaves, and one line says why", async () => {
    fetchMock
      .mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({ disputes: [OPEN] }) }))
      .mockImplementationOnce(async () => ({ ok: false, status: 410, json: async () => ({ error: "This call was erased at a customer's request, so nothing can be added to it.", erased: true }) }))
      .mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => ({ disputes: [] }) }));
    render(<DisputeQueue />);
    fireEvent.change(await screen.findByLabelText(/Reply to this dispute/i), { target: { value: "Listened back." } });
    fireEvent.click(screen.getByRole("button", { name: /^Reply$/ }));
    expect(await screen.findByText(/call was erased at a customer's request, so it can't be answered and has left the queue/i)).toBeTruthy();
    expect(await screen.findByText(/No open disputes/i)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(/try again/i)).toBeNull();
  });
});
