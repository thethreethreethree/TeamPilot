// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";

/**
 * The manager dashboard.
 *
 * It exists so a manager can decide who to coach next, so the states that matter are the ones
 * where a wrong reading changes that decision:
 *
 *   · a failed read rendering as a team that did nothing
 *   · a rate over an empty denominator rendering as 0% in a sortable column
 *   · the coaching grade appearing to be the ranking
 *   · an assigned priority section presented as if the brief had named it
 */

vi.mock("@/components/sales-coach/AgentGradeBadge", () => ({
  AgentGradeBadge: ({ agentId }: { agentId?: string }) => <span>grade:{agentId}</span>,
}));
vi.mock("@/components/sales-coach/RepSkillGrades", () => ({
  RepSkillGrades: () => <div>skill grades</div>,
}));

import { CoachAssessmentBoard } from "../CoachAssessmentBoard";

const fetchMock = vi.fn();

const AGG = (over: Record<string, unknown> = {}) => ({
  avgPitchScore: 77,
  avgBase: 67.4,
  avgBonus: 13.1,
  avgViolations: 3.5,
  counted: 75,
  pitchesTotal: 98,
  notCountedReasons: {},
  totalPoints: 5773,
  sectionAverages: { introduction: 9.8, discovery: 11.5, consulting: 8.9, close: 8.6, transitions: 4.7, delivery: 23.9 },
  ...over,
});

const KPIS = (over: Record<string, unknown> = {}) => ({
  doorsKnocked: 671,
  presentations: 98,
  sold: 20,
  doorToPresentationRate: 0.15,
  closeRate: 0.2,
  ...over,
});

const rep = (over: Record<string, unknown> = {}) => ({
  repId: "r1",
  fullName: "John Knudtson",
  avgPitchScore: 87.8,
  band: null,
  totalPoints: 1844,
  doors: 138,
  presentations: 25,
  sold: 8,
  closeRate: 32,
  lowestSection: "transitions",
  lowestSectionLabel: "Transitions",
  coachingGrade: null,
  coachingGradeNote: null,
  focus: "Lock one copper-to-fiber sentence.",
  ...over,
});

const wire = (over: Record<string, unknown> = {}) => ({
  period: "week",
  team: {
    aggregate: AGG(),
    kpis: KPIS(),
    totalPoints: 5773,
    counted: 75,
    pitchesTotal: 98,
    prizeEligible: 4,
    repCount: 5,
    minPitchesForPrize: 5,
  },
  bars: [
    { id: "introduction", label: "Introduction", avg: 9.8, max: 12, lowest: false, pointsLeft: 2.2 },
    { id: "close", label: "The close", avg: 8.6, max: 15, lowest: true, pointsLeft: 6.4 },
  ],
  priorities: [],
  reps: [rep()],
  detail: { r1: { aggregate: AGG({ counted: 9 }), kpis: KPIS() } },
  capped: false,
  unattributed: 0,
  briefGeneratedAt: null,
  // The route sends null when the flag read fails and [] when nothing is outstanding. The
  // default here is the quiet case, so a test that cares about flags passes them explicitly.
  reviewFlags: [] as unknown[],
  ...over,
});

const respond = (body: unknown, ok = true, status = 200) => {
  fetchMock.mockImplementationOnce(async () => ({ ok, status, json: async () => body }));
};
/** The board also fires a best-effort coaching-notes read; answer it with nothing by default. */
const andNotes = (team: unknown[] = []) => {
  fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ team }) }));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

describe("a failed read is not a team that did nothing", () => {
  it("says it could not read them", async () => {
    respond({}, false, 500);
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findByText(/could not be loaded/i);
    expect(screen.getByText(/not a team that did nothing/i)).toBeTruthy();
    // No zeros anywhere that could read as performance.
    expect(screen.queryByText("Team avg Pitch Score")).toBeNull();
  });

  it("tells a rep this page is not theirs, rather than showing an error", async () => {
    respond({}, false, 403);
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findByText(/Managers only/i);
    expect(screen.getByText(/Your own figures are on My Progress/i)).toBeTruthy();
  });
});

describe("the team cards", () => {
  it("shows the average with its components, and counted out of total", async () => {
    respond(wire());
    andNotes();
    render(<CoachAssessmentBoard />);
    // "77" is the team average; the rep detail repeats several card labels, which is the board's
    // own design, so assert on the text unique to the team card.
    expect(await screen.findByText(/67.4 base · \+13.1 bonus · −3.5 violations/)).toBeTruthy();
    expect(screen.getByText("75 of 98")).toBeTruthy();
    expect(screen.getByText("4 of 5")).toBeTruthy();
  });

  it("carries the denominator next to each rate", async () => {
    respond(wire());
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findByText(/of 671 doors/);
    // §3.5: a rate without its denominator reads as performance.
    expect(screen.getByText(/of 671 doors/)).toBeTruthy();
    expect(screen.getByText(/of 98 presentations/)).toBeTruthy();
  });

  it("shows an em dash, not 0%, when there is no denominator", async () => {
    respond(wire({ team: { ...wire().team, kpis: KPIS({ doorsKnocked: 0, presentations: 0, sold: 0, doorToPresentationRate: null, closeRate: null }) } }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect((await screen.findAllByText("Door → presentation")).length).toBeGreaterThan(0);
    expect(screen.queryByText("0%")).toBeNull();
  });

  it("warns when the period was truncated", async () => {
    respond(wire({ capped: true }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/cover only part of it/i)).toBeTruthy();
  });

  it("says when scored pitches belong to no rep", async () => {
    respond(wire({ unattributed: 2 }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/are not attached to a rep/i)).toBeTruthy();
  });

  // 0406 (Gong F15.12): pitches the company's score setting hides from this manager are said, never read as none.
  it("says how many pitches the score visibility setting hides; an uncounted number says so", async () => {
    respond(wire({ hiddenBySetting: 3 }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/3 scored pitches are hidden from you by/i)).toBeTruthy();
  });
  it("an uncountable hidden number says it couldn't check", async () => {
    respond(wire({ hiddenBySetting: null }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/Couldn.t check whether any scores are hidden/i)).toBeTruthy();
  });
});

describe("the reps table", () => {
  it("ranks by points and shows the grade as a column, not the order", async () => {
    respond(
      wire({
        reps: [
          rep({ repId: "big", fullName: "Big", totalPoints: 1844, avgPitchScore: 61 }),
          rep({ repId: "small", fullName: "Small", totalPoints: 200, avgPitchScore: 99 }),
        ],
        detail: { big: { aggregate: AGG({ counted: 9 }), kpis: KPIS() }, small: { aggregate: AGG({ counted: 9 }), kpis: KPIS() } },
      })
    );
    andNotes();
    const { container } = render(<CoachAssessmentBoard />);
    await screen.findAllByText("Big");
    const text = container.textContent ?? "";
    // The row order is the ranking; the coaching grade is a column and is not what orders it.
    expect(text.indexOf("Big")).toBeLessThan(text.indexOf("Small"));
    expect(screen.getAllByText(/^grade:/).length).toBeGreaterThan(0);
  });

  it("each rep is a button a keyboard can reach, and it says which rep is picked", async () => {
    respond(
      wire({
        reps: [
          rep({ repId: "big", fullName: "Big", totalPoints: 1844 }),
          rep({ repId: "small", fullName: "Small", totalPoints: 200 }),
        ],
        detail: { big: { aggregate: AGG({ counted: 9 }), kpis: KPIS() }, small: { aggregate: AGG({ counted: 9 }), kpis: KPIS() } },
      })
    );
    andNotes();
    render(<CoachAssessmentBoard />);
    const small = await screen.findByRole("button", { name: "Small" });
    expect(small.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(small);
    expect(screen.getByRole("button", { name: "Small" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Big" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("says the brief has no focus for a rep rather than leaving the cell blank", async () => {
    respond(wire({ reps: [rep({ focus: null })] }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/Not in this brief/i)).toBeTruthy();
  });

  it("shows an em dash for a rep with no scored pitch, not a section", async () => {
    respond(wire({ reps: [rep({ lowestSectionLabel: null, closeRate: null })] }));
    andNotes();
    const { container } = render(<CoachAssessmentBoard />);
    await screen.findAllByText("John Knudtson");
    expect((container.textContent ?? "").includes("—")).toBe(true);
  });
});

describe("the priority cards", () => {
  it("says when there is no brief instead of drawing three empty cards", async () => {
    respond(wire({ priorities: [] }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/No training brief yet/i)).toBeTruthy();
  });

  it("marks a card whose section was assigned rather than named", async () => {
    respond(
      wire({
        priorities: [
          { rank: 1, section: "close", sectionLabel: "The close", title: "Be bolder", why: "general", teamAvg: 8.6, max: 15, pointsLeft: 6.4, matched: false },
        ],
      })
    );
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/matched by largest gap/i)).toBeTruthy();
  });

  it("does not mark a card the brief actually named", async () => {
    respond(
      wire({
        priorities: [
          { rank: 1, section: "close", sectionLabel: "The close", title: "The close is weak", why: "", teamAvg: 8.6, max: 15, pointsLeft: 6.4, matched: true },
        ],
      })
    );
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findByText("The close is weak");
    expect(screen.queryByText(/matched by largest gap/i)).toBeNull();
  });
});

describe("what the rebuild had to keep", () => {
  it("keeps the Generate missing action", async () => {
    // Guide item 4 says to keep it, and it is a manager's only route to sessions that never got
    // a dissect. A rebuild that dropped it would look better and do less.
    respond(wire());
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByRole("button", { name: /Generate missing/i })).toBeTruthy();
  });

  it("says nothing is outstanding when the flag read came back EMPTY", async () => {
    // This test used to assert the sentence "Rude-or-dismissive flags are not wired into this
    // list yet" — a test whose whole content was that a feature did not exist. It is now wired,
    // so the assertion is replaced by the two facts it was standing in for: an empty queue is
    // said, and a FAILED one is said differently.
    respond(wire({ reviewFlags: [] }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/No rude-or-dismissive flags awaiting review/i)).toBeTruthy();
  });

  it("does NOT render a failed flag read as an empty queue", async () => {
    // On this card the wrong one reads as reassurance: "nobody has been rude this week" when the
    // truth is "nobody looked".
    respond(wire({ reviewFlags: null }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/could not be read/i)).toBeTruthy();
    expect(screen.queryByText(/No rude-or-dismissive flags awaiting review/i)).toBeNull();
  });

  it("renders a real flag with the rep, the cost and what the scorer heard", async () => {
    respond(
      wire({
        reviewFlags: [
          {
            pitchId: "p9",
            repId: "rep-9",
            repName: "Anthony A.",
            itemId: "viol.rude",
            label: "Rude, dismissive, or condescending to the customer",
            deduction: 10,
            recordedAt: "2026-09-17T16:00:00.000Z",
            evidence: "Cut the customer off mid-sentence.",
            atSeconds: 312,
          },
        ],
      })
    );
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/Anthony A\. · Rude, dismissive/)).toBeTruthy();
    expect(screen.getByText(/−10 applied\. Confirm or remove\./)).toBeTruthy();
    expect(screen.getByText(/Cut the customer off mid-sentence/)).toBeTruthy();
  });

  it("keeps the skill scores in rep detail", async () => {
    respond(wire());
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText("skill grades")).toBeTruthy();
  });

  it("shows coaching notes when the second read returns them", async () => {
    respond(wire());
    andNotes([{ agentId: "r1", agentName: "John", strengths: ["Anchored the visit"], growthAreas: ["Opening got tangled"], strategies: [], dissectCount: 3 }]);
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText("Anchored the visit")).toBeTruthy();
    expect(screen.getByText("Opening got tangled")).toBeTruthy();
  });

  it("says there is no coaching signal rather than leaving the panel blank", async () => {
    respond(wire());
    andNotes([]);
    render(<CoachAssessmentBoard />);
    expect((await screen.findAllByText(/No coaching signal yet/i)).length).toBe(2);
  });

  it("a failed notes read says so, never that the rep has no coaching signal (review 2026-12-15)", async () => {
    respond(wire());
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ error: "x" }) }));
    render(<CoachAssessmentBoard />);
    // Said once for the panel, with Try again, which reads the notes again (2026-12-24 sweep).
    const line = (await screen.findAllByText(/Couldn't load the coaching notes/i));
    expect(line.length).toBe(1);
    expect(screen.queryByText(/No coaching signal yet/i)).toBeNull();
    const notesReads = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes("coach-assessment")).length;
    const before = notesReads();
    fireEvent.click(within(line[0]!.closest('[role="alert"]') as HTMLElement).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(notesReads()).toBe(before + 1));
  });
});

describe("the period toggle", () => {
  it("refetches with the chosen period", async () => {
    respond(wire());
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findAllByText("77");
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("period=month"))).toBe(true);
  });
});

// 2026-12-10: Day/Week count the viewer's local day, like the rep's own screen.
describe("the period carries the viewer's day", () => {
  it("sends today's local date with the period", async () => {
    respond(wire());
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findAllByText("77");
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => /period=\w+&today=\d{4}-\d{2}-\d{2}/.test(u))).toBe(true);
  });
});

// 2026-12-10: a rep with no counted pitch was drawn at zero with a red delta on every section.
describe("a rep with no counted pitches", () => {
  it("says so and draws no red deltas", async () => {
    respond(wire({ detail: { r1: { aggregate: AGG({ counted: 0 }), kpis: KPIS() } } }));
    andNotes();
    render(<CoachAssessmentBoard />);
    expect(await screen.findByText(/No counted pitches for this period yet/)).toBeTruthy();
  });
});

describe("a brief that could not be read is not a brief that does not exist", () => {
  it("says the brief failed to load, and never asks for a rebuild over it", async () => {
    respond(wire({ briefFailed: true, reps: [rep({ focus: null })] }));
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findByText(/Couldn.t load the training brief/);
    expect(screen.queryByText(/No training brief yet/)).toBeNull();
    expect(screen.queryByText(/Rebuild the brief/)).toBeNull();
    expect(screen.getByText(/Couldn.t load the brief\./)).toBeTruthy();
  });
  it("Try again on the brief line reads the board again with the board left on screen (2026-12-24 sweep)", async () => {
    let dash: "briefFailed" | "ok" | "down" = "briefFailed";
    let reads = 0;
    fetchMock.mockImplementation(async (u: string) => {
      if (String(u).includes("coach-assessment/dashboard")) {
        reads += 1;
        if (dash === "down") return { ok: false, status: 500, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => wire({ briefFailed: dash === "briefFailed", reps: [rep({ focus: null })] }) };
      }
      return { ok: true, status: 200, json: async () => ({ team: [] }) };
    });
    render(<CoachAssessmentBoard />);
    const line = (await screen.findByText(/Couldn.t load the training brief/)).closest('[role="alert"]') as HTMLElement;
    expect(line.textContent).not.toContain("Refresh");
    dash = "down";
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await within(line).findByText(/It still did not load/)).toBeTruthy();
    expect(screen.queryByText(/The team.s figures could not be loaded/)).toBeNull();
    expect(screen.queryByText(/Loading the team.s figures/)).toBeNull();
    dash = "ok";
    fireEvent.click(within(line).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No training brief yet/)).toBeTruthy();
    expect(screen.queryByText(/Couldn.t load the training brief/)).toBeNull();
    expect(reads).toBe(3);
  });
  it("with no brief yet, still says so and offers the rebuild", async () => {
    respond(wire({ reps: [rep({ focus: null })] }));
    andNotes();
    render(<CoachAssessmentBoard />);
    await screen.findByText(/No training brief yet/);
    expect(screen.getByText(/Rebuild the brief to generate a focus/)).toBeTruthy();
  });
});

// Moses's revisions (2026-12-23): on the Remote Sales board the door figures and the four point averages he marked are
// collapsed by default, never deleted; Presentations, Sold and Close rate stay up front. The door-to-door board is
// unchanged (its tests above).
describe("the Remote Sales board (module=remote_sales)", () => {
  const remoteWire = () =>
    wire({
      team: { ...wire().team, kpis: KPIS({ doorsKnocked: 0, doorToPresentationRate: null, presentations: 12, sold: 3, closeRate: 0.5, withOutcome: 6 }) },
      detail: { r1: { aggregate: AGG({ counted: 9 }), kpis: KPIS({ doorsKnocked: 0, doorToPresentationRate: null, presentations: 9, sold: 2, closeRate: 0.4, withOutcome: 5 }) } },
    });
  it("asks for the phone and video board", async () => {
    respond(remoteWire());
    andNotes();
    render(<CoachAssessmentBoard module="remote_sales" />);
    await screen.findByText("Team activity");
    expect(String(fetchMock.mock.calls[0]![0])).toContain("module=remote_sales");
  });
  it("keeps Presentations, Sold and Close rate, with the close rate's denominator; the door figures are collapsed", async () => {
    respond(remoteWire());
    andNotes();
    render(<CoachAssessmentBoard module="remote_sales" />);
    await screen.findByText("Team activity");
    expect(screen.getAllByText("Presentations").length).toBeGreaterThan(0);
    expect(screen.getByText("of 6 with an outcome")).toBeTruthy();
    expect(screen.queryByText("Doors knocked")).toBeNull();
    const doors = screen.getByRole("button", { name: "Door-to-door figures" });
    expect(doors.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(doors);
    expect(screen.getAllByText("Doors knocked").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Door → presentation").length).toBeGreaterThan(0);
    // Door logs are not read for phone and video calls: the figures say so, never a confident 0 (C6, 2026-12-24).
    expect(screen.getAllByText("not counted for phone and video calls").length).toBe(2);
    expect(screen.queryByText("from door logs")).toBeNull();
  });
  it("the reps table hides the Doors column until asked, and keeps Pres., Sold and Close %", async () => {
    respond(remoteWire());
    andNotes();
    render(<CoachAssessmentBoard module="remote_sales" />);
    await screen.findByText("Reps");
    const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers()).not.toContain("Doors");
    expect(headers()).toEqual(expect.arrayContaining(["Pres.", "Sold", "Close %"]));
    fireEvent.click(screen.getByRole("button", { name: "Show the Doors column" }));
    expect(headers()).toContain("Doors");
    // The row's door count is not read for phone and video calls: a dash, not the number on the wire.
    expect(screen.queryByRole("cell", { name: "138" })).toBeNull();
    expect(screen.getAllByRole("cell", { name: "—" }).length).toBeGreaterThan(0);
  });
  it("rep detail shows presentations, sold, close rate and average score; the rest is under More figures, collapsed", async () => {
    respond(remoteWire());
    andNotes();
    render(<CoachAssessmentBoard module="remote_sales" />);
    await screen.findByText("Overview");
    expect(screen.getByText("of 5 with an outcome")).toBeTruthy();
    expect(screen.queryByText("Avg violations")).toBeNull();
    expect(screen.queryByText("Avg bonus")).toBeNull();
    const more = screen.getByRole("button", { name: "More figures" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    for (const label of ["Total points", "Avg base", "Avg bonus", "Avg violations"]) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  });
  it("no outcome on any call reads as such, not as a 0% close rate", async () => {
    const w = remoteWire();
    (w.team as { kpis: Record<string, unknown> }).kpis = KPIS({ doorsKnocked: 0, doorToPresentationRate: null, presentations: 4, sold: 0, closeRate: null, withOutcome: 0 });
    respond(w);
    andNotes();
    render(<CoachAssessmentBoard module="remote_sales" />);
    await screen.findByText("Team activity");
    expect(screen.getByText("no call outcomes yet")).toBeTruthy();
  });
});

describe("Generate missing with no answer (batch I, 2026-12-24)", () => {
  it("says some reviews may have been made and reads the board again, never 'couldn't generate'", async () => {
    let boardReads = 0;
    fetchMock.mockImplementation(async (input: unknown, init?: { method?: string }) => {
      const url = String(input);
      if (url.includes("backfill-dissects") && init?.method === "POST") throw new TypeError("Failed to fetch");
      if (url.includes("coaching-notes") || url.includes("notes")) return { ok: true, status: 200, json: async () => ({ team: [] }), text: async () => JSON.stringify({ team: [] }) };
      if (url.includes("coach-assessment/dashboard")) boardReads += 1;
      return { ok: true, status: 200, json: async () => wire(), text: async () => JSON.stringify(wire()) };
    });
    render(<CoachAssessmentBoard />);
    const btn = await screen.findByRole("button", { name: /Generate missing/i });
    const before = boardReads;
    fireEvent.click(btn);
    expect(await screen.findByText(/may have gone through/)).toBeTruthy();
    await waitFor(() => expect(boardReads).toBeGreaterThan(before));
    expect(screen.queryByText(/Couldn't generate the missing reviews/)).toBeNull();
  });
});
