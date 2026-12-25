import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The read side has exactly one way to undo 0254, and it is the obvious one: sum the element rows
 * to show section totals. On an objection-free pitch those rows are at raw rubric weight and
 * Delivery was scaled to 35, so the sum disagrees with the score on the same screen.
 *
 * The fixture below is built to make that visible — element rows that deliberately do NOT sum to
 * the stored section verdict — so a reader that recomputes fails rather than coincidentally agrees.
 */

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { createClient } from "@/lib/supabase/server";
import { readPitchScore, PitchScoreReadError } from "../readPitchScore";
import { BONUSES_BY_ID, ELEMENTS_BY_ID, SECTIONS } from "../rubric";

const asMock = (fn: unknown) => fn as ReturnType<typeof vi.fn>;

const PITCH = {
  id: "p1",
  rep_id: "rep1",
  session_id: "sess1",
  recorded_at: "2026-09-04T18:00:00.000Z",
  duration_s: 412,
  audio_url: "https://example.test/a.mp3",
  outcome: "sold",
  base: 62.4,
  bonus: 20,
  violations: 2,
  total: 80.4,
  band: "Strong",
  qualifying: true,
  not_qualifying_reason: null,
  delivery_scaled: true,
  rubric_version: "attfiber-v1",
  section_points: {
    introduction: 9.5,
    discovery: 12.0,
    consulting: 8.4,
    close: 8.6,
    transitions: 4.7,
    delivery: 19.2,
  },
};

// Raw rubric weight — 12.6 of Delivery, against a stored, scaled section verdict of 19.2.
const ELEMENT_ROWS = [
  { element_id: "deliv.tone", grade: "partial", points: 3.5, timestamp_s: 200, evidence: "wobbled" },
  { element_id: "deliv.pace", grade: "hit", points: 4, timestamp_s: null, evidence: null },
  { element_id: "intro.trucks", grade: "hit", points: 3, timestamp_s: 8, evidence: "crews" },
  { element_id: "deliv.spokenYes", grade: "partial", points: 2, timestamp_s: null, evidence: null },
  { element_id: "deliv.questionQuality", grade: "missed", points: 0, timestamp_s: null, evidence: null },
  { element_id: "retired.element", grade: "hit", points: 9, timestamp_s: null, evidence: null },
];

const EVENT_ROWS = [
  { type: "bonus", item_id: "bonus.directv", points: 5, timestamp_s: 300, evidence: "full pitch", confidence: null },
  { type: "rejected_bonus", item_id: "bonus.inside", points: 0, timestamp_s: 91, evidence: "a door, maybe", confidence: 0.62 },
];

let ordered: { col: string; ascending: boolean } | null = null;
let limited: number | null = null;

const mockDb = (
  opts: {
    pitch?: unknown;
    error?: { message: string };
    elementsError?: { message: string };
    disputeEvents?: unknown[];
    overrides?: unknown[];
  } = {}
) => {
  const from = vi.fn((table: string) => {
    if (table === "pitch_scores") {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.maybeSingle = async () => ({
        data: "pitch" in opts ? opts.pitch : PITCH,
        error: opts.error ?? null,
      });
      return chain;
    }
    // `events` is the dispute/answer thread — a different query shape (in + order + limit) from
    // the two pitch child tables, so the mock has to answer it differently or the reader gets
    // element rows where it expects events.
    // Overrides are ordered + limited, which `.eq()`-resolves-to-rows would not survive. Kept a
    // distinct branch so a reader that forgets the order/limit fails here rather than reading an
    // unbounded table in production.
    if (table === "pitch_score_overrides") {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) chain[m] = () => chain;
      // RECORDS what was asked for, rather than accepting anything. A mock that swallows `.order()`
      // makes "newest first" untestable: the rows come back in fixture order either way, so a
      // reader that asked the database for OLDEST first would pass. Same reasoning as the period
      // reader's mock, which recorded filters and caught a real `.eq()`-after-`.limit()` bug.
      chain.order = (col: string, o: { ascending: boolean }) => {
        ordered = { col, ...o };
        return chain;
      };
      chain.limit = async (n: number) => {
        limited = n;
        return { data: opts.overrides ?? [], error: null };
      };
      return chain;
    }
    if (table === "events") {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) chain[m] = () => chain;
      chain.limit = async () => ({ data: opts.disputeEvents ?? [], error: null });
      return chain;
    }
    const rows = table === "pitch_score_elements" ? ELEMENT_ROWS : EVENT_ROWS;
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = async () =>
      table === "pitch_score_elements" && opts.elementsError
        ? { data: null, error: opts.elementsError }
        : { data: rows, error: null };
    return chain;
  });
  ordered = null;
  limited = null;
  const client = { from };
  asMock(createClient).mockResolvedValue(client);
  return client;
};

beforeEach(() => {
  vi.clearAllMocks();
  mockDb();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("section totals come from the verdict, not the rows", () => {
  it("returns the STORED Delivery total, which the element rows do not sum to", async () => {
    const pitch = await readPitchScore("sess1");
    const delivery = pitch!.sectionPoints.find((s) => s.id === "delivery")!;
    expect(delivery.points).toBe(19.2);

    // Proof the fixture discriminates: re-summing gives a different, wrong answer.
    const resummed = pitch!.elements
      .filter((e) => e.section === "delivery")
      .reduce((s, e) => s + e.points, 0);
    expect(resummed).toBe(9.5);
    expect(resummed).not.toBe(delivery.points);
  });

  it("returns every section in rubric order, with its max", async () => {
    const pitch = await readPitchScore("sess1");
    expect(pitch!.sectionPoints.map((s) => s.id)).toEqual(SECTIONS.map((s) => s.id));
    expect(pitch!.sectionPoints.map((s) => s.maxPoints)).toEqual(SECTIONS.map((s) => s.maxPoints));
  });

  it("gives an EMPTY section list for a pitch stored before 0254, not a re-summed guess", async () => {
    // A wrong reconciliation on this screen is worse than an absent one: the rep would see a
    // Delivery figure that contradicts their own score and have no way to tell which is right.
    mockDb({ pitch: { ...PITCH, section_points: null } });
    const pitch = await readPitchScore("sess1");
    expect(pitch!.sectionPoints).toEqual([]);
    expect(pitch!.base).toBe(62.4);
  });
});

describe("elements", () => {
  it("orders them by the rubric, not by how the model happened to grade them", async () => {
    const pitch = await readPitchScore("sess1");
    // intro.trucks was FOURTH from last in the stored rows; Introduction comes first in the rubric.
    expect(pitch!.elements[0]!.elementId).toBe("intro.trucks");
  });

  it("resolves the rubric label and max so every screen shows the same words", async () => {
    const pitch = await readPitchScore("sess1");
    const tone = pitch!.elements.find((e) => e.elementId === "deliv.tone")!;
    expect(tone).toMatchObject({ label: "Tone and certainty", maxPoints: 7, points: 3.5 });
  });

  it("keeps a retired element rather than dropping it, so an old pitch still explains itself", async () => {
    // A rubric bump can retire an element. The grade was real when it was given; hiding it would
    // leave points in `base` that nothing on screen accounts for.
    const pitch = await readPitchScore("sess1");
    const retired = pitch!.elements.find((e) => e.elementId === "retired.element")!;
    expect(retired).toMatchObject({ label: "retired.element", section: null, maxPoints: null });
  });

  it("preserves a null timestamp as null rather than 0", async () => {
    // 0 is a real offset — the start of the recording. Coercing null to it sends the rep's play
    // button to the beginning and presents that as where the evidence was.
    const pitch = await readPitchScore("sess1");
    expect(pitch!.elements.find((e) => e.elementId === "deliv.pace")!.timestampS).toBeNull();
  });
});

describe("events", () => {
  it("carries the rejected bonus and its confidence to the dispute", async () => {
    const pitch = await readPitchScore("sess1");
    expect(pitch!.events.find((e) => e.type === "rejected_bonus")).toMatchObject({
      itemId: "bonus.inside",
      points: 0,
      confidence: 0.62,
      evidence: "a door, maybe",
    });
  });
});

describe("the rep's own dispute threads come back with the pitch", () => {
  const ev = (kind: string, at: string, extra: Record<string, unknown> = {}) => ({
    id: `${kind}-${at}`,
    actor: kind.endsWith("answered") ? "mgr1" : "rep1",
    kind,
    subject: "pitch:p1",
    created_at: at,
    payload: { pitch_id: "p1", rep_id: "rep1", item_id: "deliv.tone", note: "n", ...extra },
  });

  it("pairs an answer with the dispute it answers", async () => {
    mockDb({
      disputeEvents: [
        ev("coach.pitch_score_disputed", "2026-09-20T10:00:00Z", { note: "I was confident" }),
        ev("coach.pitch_score_answered", "2026-09-20T11:00:00Z", { note: "You are right" }),
      ],
    });
    const pitch = await readPitchScore("sess1");
    expect(pitch!.disputes).toHaveLength(1);
    expect(pitch!.disputes[0]!.answer?.note).toBe("You are right");
    expect(pitch!.disputes[0]!.open).toBe(false);
  });

  it("shows an unanswered dispute as still open", async () => {
    mockDb({ disputeEvents: [ev("coach.pitch_score_disputed", "2026-09-20T10:00:00Z")] });
    const pitch = await readPitchScore("sess1");
    expect(pitch!.disputes[0]!.open).toBe(true);
    expect(pitch!.disputes[0]!.answer).toBeNull();
  });

  it("agrees with the manager's queue about a RE-FILED dispute being open again", async () => {
    // The same replay function decides this on both sides, which is the point. Two copies of the
    // rule would let the rep see "answered" while the manager sees "open", or the reverse.
    mockDb({
      disputeEvents: [
        ev("coach.pitch_score_disputed", "2026-09-20T10:00:00Z"),
        ev("coach.pitch_score_answered", "2026-09-20T11:00:00Z"),
        ev("coach.pitch_score_disputed", "2026-09-20T12:00:00Z", { note: "Still wrong" }),
      ],
    });
    const pitch = await readPitchScore("sess1");
    const newest = pitch!.disputes[0]!;
    expect(newest).toMatchObject({ note: "Still wrong", open: true });
  });

  it("returns an empty list when the rep has never disputed anything", async () => {
    const pitch = await readPitchScore("sess1");
    expect(pitch!.disputes).toEqual([]);
  });
});

describe("manager corrections come back with the pitch", () => {
  // The rep reads these, and that is the requirement, not a nicety: 0255's select policy grants
  // the rep whose score it is. An override the rep cannot see is a silent correction, which is the
  // exact thing "with the change logged" (rubric p.7) exists to prevent.
  const OVR = [
    {
      id: "o2",
      item_type: "bonus",
      item_id: "bonus.directv",
      old_value: "removed",
      new_value: "awarded",
      reason: "Heard the DirecTV pitch at 6:10 — the scorer missed it.",
      actor_id: "mgr1",
      created_at: "2026-09-20T12:00:00.000Z",
    },
    {
      id: "o1",
      item_type: "element",
      item_id: "close.paperwork",
      old_value: "missed",
      new_value: "hit",
      reason: "They did move straight to customer info.",
      actor_id: "mgr1",
      created_at: "2026-09-19T09:00:00.000Z",
    },
  ];

  it("labels each row from the rubric, so it reads without a lookup", async () => {
    mockDb({ overrides: OVR });
    const pitch = await readPitchScore("sess1");
    // Derived from the rubric, never typed out: a hand-copied label passes while disagreeing with
    // what the rest of the screen calls the same item.
    expect(pitch!.overrides[0]!.itemLabel).toBe(BONUSES_BY_ID.get("bonus.directv")!.label);
    expect(pitch!.overrides[1]!.itemLabel).toBe(ELEMENTS_BY_ID.get("close.paperwork")!.label);
  });

  it("asks the database for newest first, and keeps that order", async () => {
    mockDb({ overrides: OVR });
    const pitch = await readPitchScore("sess1");
    // BOTH halves. The mapper preserving array order is worthless if the query asked for oldest
    // first — the rows arrive in the wrong order and the mapper faithfully keeps them that way.
    expect(ordered).toEqual({ col: "created_at", ascending: false });
    expect(pitch!.overrides.map((o) => o.id)).toEqual(["o2", "o1"]);
  });

  it("bounds the read", async () => {
    // PostgREST caps a select at max_rows anyway; an unbounded read of an append-only log on a
    // heavily-corrected pitch is a slow page that silently truncates. Same lesson as the dispute
    // reader's false `.limit(2000)`.
    mockDb({ overrides: OVR });
    await readPitchScore("sess1");
    expect(limited).toBe(100);
  });

  it("carries the reason and who applied it", async () => {
    mockDb({ overrides: OVR });
    const pitch = await readPitchScore("sess1");
    expect(pitch!.overrides[0]).toMatchObject({
      itemType: "bonus",
      oldValue: "removed",
      newValue: "awarded",
      actorId: "mgr1",
    });
    expect(pitch!.overrides[0]!.reason).toContain("6:10");
  });

  it("still shows an override whose item a later rubric retired", async () => {
    // The correction HAPPENED and it moved the total. Dropping the row because the id is no longer
    // in the rubric would leave points on screen that nothing explains — the same reasoning that
    // keeps a retired element's row out of the section sum but still on the record.
    mockDb({
      overrides: [{ ...OVR[1], item_id: "retired.element", item_type: "element" }],
    });
    const pitch = await readPitchScore("sess1");
    expect(pitch!.overrides).toHaveLength(1);
    expect(pitch!.overrides[0]!.itemLabel).toBe("retired.element");
  });

  it("returns an empty list when no manager has touched the pitch", async () => {
    const pitch = await readPitchScore("sess1");
    expect(pitch!.overrides).toEqual([]);
  });
});

describe("a failed read is not an unscored pitch", () => {
  it("logs and THROWS when the query errors — null would read as 'not scored' (2026-10-08)", async () => {
    mockDb({ error: { message: "permission denied for table pitches" } });
    await expect(readPitchScore("sess1")).rejects.toBeInstanceOf(PitchScoreReadError);
    // Returning null silently would tell a rep their pitch was never scored when the read failed —
    // the error-as-no-data class. The error must be on the record.
    expect(console.error).toHaveBeenCalled();
    expect(String(asMock(console.error).mock.calls[0]![0])).toContain("permission denied");
  });

  it("a failed EVIDENCE read throws too, never a scored pitch with no evidence", async () => {
    mockDb({ elementsError: { message: "statement timeout" } });
    await expect(readPitchScore("sess1")).rejects.toBeInstanceOf(PitchScoreReadError);
    expect(String(asMock(console.error).mock.calls[0]![0])).toContain("statement timeout");
  });

  it("returns null without logging when there genuinely is no pitch", async () => {
    mockDb({ pitch: null });
    expect(await readPitchScore("sess1")).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe("scoredAt (review round 41)", () => {
  it("is the newest evidence row's time, compared as a time, so a re-score that lands changes it", async () => {
    const rows = [...ELEMENT_ROWS, ...EVENT_ROWS] as Array<Record<string, unknown>>;
    const times = [
      "2026-09-04T18:00:01.5+00:00",
      "2026-09-04T18:00:01.25+00:00",
      "2026-09-04T18:00:09+00:00",
      // Sorts last as text, but is two hours earlier.
      "2026-09-04T18:00:10+02:00",
    ];
    rows.forEach((r, i) => { r.created_at = times[i % times.length]; });
    try {
      const pitch = await readPitchScore("sess1");
      expect(pitch!.scoredAt).toBe("2026-09-04T18:00:09+00:00");
    } finally {
      rows.forEach((r) => { delete r.created_at; });
    }
  });

  it("is null for a score with no evidence row times", async () => {
    const pitch = await readPitchScore("sess1");
    expect(pitch!.scoredAt).toBeNull();
  });
});
