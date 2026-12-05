import { describe, it, expect } from "vitest";
import {
  momentsNote,
  linesFromWords, redactLines, sentenceLines, numberedTranscript, parseFieldMoments, fieldStats, readFieldStats,
  averageFieldStats, mmss, LINE_MAX_WORDS, doorConversation,
} from "../pitchLines";

const w = (text: string, start: number, end: number, type = "word") => ({ text, start, end, type });
const sp = () => ({ text: " ", start: null, end: null, type: "spacing" });

describe("linesFromWords", () => {
  it("ends a line at sentence punctuation and keeps its times in ms", () => {
    const lines = linesFromWords([w("Hi", 0.2, 0.4), sp(), w("there.", 0.5, 0.8), sp(), w("Got", 1.0, 1.2), sp(), w("fiber?", 1.3, 1.7)]);
    expect(lines).toEqual([
      { startMs: 200, endMs: 800, text: "Hi there." },
      { startMs: 1000, endMs: 1700, text: "Got fiber?" },
    ]);
  });
  it("ends a line at a long pause, and leaves out audio events", () => {
    const lines = linesFromWords([w("so", 0, 0.2), w("[door closes]", 0.3, 0.5, "audio_event"), w("anyway", 3, 3.3)]);
    expect(lines.map((l) => l.text)).toEqual(["so", "anyway"]);
  });
  it("caps a line's words", () => {
    const words = Array.from({ length: LINE_MAX_WORDS + 5 }, (_, i) => w("a", i * 0.1, i * 0.1 + 0.05));
    expect(linesFromWords(words)[0]!.text.split(" ")).toHaveLength(LINE_MAX_WORDS);
  });
  it("untimed words make no lines", () => {
    expect(linesFromWords([{ text: "hi", start: null, end: null, type: "word" }])).toEqual([]);
  });
});

describe("redactLines", () => {
  const redact = (t: string) => t.replace(/\d{9,}/g, "[number]").replace(/(\d{3}) (\d{3}) (\d{3})/g, "[number]");
  it("redacts each line", () => {
    expect(redactLines([{ startMs: 0, endMs: 1, text: "card 123456789." }], redact)?.[0]!.text).toBe("card [number].");
  });
  it("stores NO lines when a number split across lines would escape line-by-line redaction", () => {
    const lines = [{ startMs: 0, endMs: 1, text: "it's 123" }, { startMs: 2, endMs: 3, text: "456 789" }];
    expect(redactLines(lines, redact)).toBeNull();
  });
});

describe("speakers (A39: carried from the recording, never guessed per line)", () => {
  it("a new speaker starts a new line, and the line keeps the speaker", () => {
    const lines = linesFromWords([
      { ...w("Hi", 0, 0.2), speaker: "speaker_0" }, sp(), { ...w("there", 0.3, 0.5), speaker: "speaker_0" },
      { ...w("Hello", 0.6, 0.9), speaker: "speaker_1" },
    ]);
    expect(lines).toEqual([
      { startMs: 0, endMs: 500, text: "Hi there", speaker: "speaker_0" },
      { startMs: 600, endMs: 900, text: "Hello", speaker: "speaker_1" },
    ]);
  });
  it("the read sees each line's speaker letter", () => {
    expect(numberedTranscript([{ text: "Hi.", speaker: "s9" }, { text: "Yes?", speaker: "s4" }, { text: "Fiber.", speaker: "s9" }])).toBe(
      "1. [A] Hi.\n2. [B] Yes?\n3. [A] Fiber.",
    );
  });
  const lines = [{ speaker: "s0" }, { speaker: "s1" }, { speaker: "s0" }, { speaker: "s1" }, { speaker: "s0" }];
  it("speaker gate, allowed: rep's question/pitch/close and the other side's objection are kept", () => {
    expect(parseFieldMoments({ rep_speaker: "A", first_question: 1, pitch_start: 3, objections: [4], close_attempts: [5] }, lines)).toEqual({
      firstQuestion: 0, pitchStart: 2, objections: [3], closeAttempts: [4], repSpeaker: "s0",
    });
  });
  it("speaker gate, refused: a question or close on the prospect's line, an objection on the rep's line, are dropped", () => {
    expect(parseFieldMoments({ rep_speaker: "A", first_question: 2, pitch_start: 4, objections: [1, 3], close_attempts: [2, 4] }, lines)).toEqual({
      firstQuestion: null, pitchStart: null, objections: [], closeAttempts: [], repSpeaker: "s0",
    });
  });
  it("a rep letter that isn't a speaker turns the gate off rather than guessing", () => {
    expect(parseFieldMoments({ rep_speaker: "Z", first_question: 2 }, lines)?.repSpeaker).toBeNull();
    expect(parseFieldMoments({ rep_speaker: "Z", first_question: 2 }, lines)?.firstQuestion).toBe(1);
  });
});

describe("parseFieldMoments", () => {
  it("keeps real lines (1-based in, 0-based out), drops the rest, dedupes and sorts", () => {
    expect(parseFieldMoments({ first_question: 2, pitch_start: 9, objections: [3, 3, 0, 2.5, "4"], close_attempts: [5, 4] }, 5)).toEqual({
      firstQuestion: 1, pitchStart: null, objections: [2], closeAttempts: [3, 4], repSpeaker: null,
    });
  });
  it("no moments → null; zero lines → null", () => {
    expect(parseFieldMoments(undefined, 4)).toBeNull();
    expect(parseFieldMoments({ first_question: 1 }, 0)).toBeNull();
  });
});

describe("fieldStats", () => {
  const m = { firstQuestion: 1, pitchStart: 2, objections: [3], closeAttempts: [3, 4], repSpeaker: null };
  it("times come from the lines' starts", () => {
    const s = fieldStats(m, [{ startMs: 0 }, { startMs: 12_000 }, { startMs: 40_000 }, { startMs: 50_000 }, { startMs: 60_000 }]);
    expect(s).toMatchObject({ timed: true, firstQuestionMs: 12_000, pitchStartMs: 40_000, objections: 1, closeAttempts: 2 });
    expect(readFieldStats(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it("no clock → counts only, no times", () => {
    expect(fieldStats(m, null)).toMatchObject({ timed: false, firstQuestionMs: null, pitchStartMs: null, objections: 1, closeAttempts: 2 });
  });
  it("readFieldStats refuses what isn't one", () => {
    expect(readFieldStats(null)).toBeNull();
    expect(readFieldStats({ v: 2, objections: 1, closeAttempts: 1 })).toBeNull();
  });
});

describe("averageFieldStats", () => {
  it("averages each time only over pitches that have it, and says how many", () => {
    const a = fieldStats({ firstQuestion: 0, pitchStart: 1, objections: [], closeAttempts: [1], repSpeaker: null }, [{ startMs: 10_000 }, { startMs: 30_000 }]);
    const b = fieldStats({ firstQuestion: 0, pitchStart: null, objections: [0, 1], closeAttempts: [], repSpeaker: null }, null);
    const r = averageFieldStats([a, b]);
    expect(r).toMatchObject({ pitches: 2, avgFirstQuestionMs: 10_000, firstQuestionFrom: 1, avgPitchStartMs: 30_000, pitchStartFrom: 1, avgObjections: 1, avgCloseAttempts: 0.5, closeAskedShare: 0.5 });
  });
  it("no pitches → nulls, never zeros", () => {
    expect(averageFieldStats([])).toMatchObject({ pitches: 0, avgFirstQuestionMs: null, avgObjections: null, closeAskedShare: null });
  });
});

describe("text helpers", () => {
  it("sentenceLines + numberedTranscript", () => {
    expect(sentenceLines("Hi there. Do you have fiber? No")).toEqual(["Hi there.", "Do you have fiber?", "No"]);
    expect(numberedTranscript(["a", "b"])).toBe("1. a\n2. b");
    expect(mmss(75_400)).toBe("1:15");
  });
});

describe("doorConversation (remote's definitions on door lines)", () => {
  const L = (speaker: string, startMs: number, endMs: number, text = "x") => ({ speaker, startMs, endMs, text });
  const lines = [L("c", 0, 2_000), L("r", 2_500, 12_500), L("c", 13_000, 16_000), L("r", 17_000, 20_000)];
  it("allowed: rep known → talk ratio by time, monologue, customer story, patience, lanes", () => {
    const c = doorConversation(lines, "r")!;
    expect(c.talkRatioTime).toBeCloseTo(13_000 / 18_000);
    expect(c.longestRepMonologueMs).toBe(10_000);
    expect(c.longestCustomerStoryMs).toBe(3_000);
    expect(c.patienceMs).toBe(750); // gaps 500 and 1000 → median 750
    expect(c.lanes).toEqual({ rep: [[2_500, 12_500], [17_000, 20_000]], customer: [[0, 2_000], [13_000, 16_000]] });
    expect(c.totalMs).toBe(20_000);
  });
  it("refused: no rep named, a rep that never speaks, or no speakers → no numbers rather than guessed ones", () => {
    expect(doorConversation(lines, null)).toBeNull();
    expect(doorConversation(lines, "zz")).toBeNull();
    expect(doorConversation([{ startMs: 0, endMs: 1_000, text: "hi" }], "r")).toBeNull();
    expect(doorConversation(null, "r")).toBeNull();
  });
  it("a zero-length line is left out, never thrown on", () => {
    expect(doorConversation([...lines, L("r", 21_000, 21_000)], "r")?.longestRepMonologueMs).toBe(10_000);
  });
});

describe("talk numbers kept with the stats (period averages without transcript reads)", () => {
  const L = (speaker: string, startMs: number, endMs: number) => ({ speaker, startMs, endMs, text: "x" });
  const lines = [L("c", 0, 2_000), L("r", 2_500, 12_500), L("c", 13_000, 16_000), L("r", 17_000, 20_000)];
  const m = { firstQuestion: 1, pitchStart: 1, objections: [2], closeAttempts: [3], repSpeaker: "r" };
  it("allowed: timed lines + a named rep → talk kept; averages say how many pitches they rest on", () => {
    const s = fieldStats(m, lines);
    expect(s.talk).toEqual({ repShare: 13_000 / 18_000, longestMonologueMs: 10_000, longestStoryMs: 3_000, patienceMs: 750 });
    const avg = averageFieldStats([s, fieldStats({ ...m, repSpeaker: null }, lines)]);
    expect(avg.talk).toMatchObject({ talkFrom: 1, longestMonologueMs: 10_000, patienceMs: 750 });
  });
  it("refused: no rep, or times without speakers → no talk; no pitch with talk → null average", () => {
    expect(fieldStats({ ...m, repSpeaker: null }, lines).talk).toBeNull();
    expect(fieldStats(m, [{ startMs: 0 }, { startMs: 1 }, { startMs: 2 }, { startMs: 3 }]).talk).toBeNull();
    expect(averageFieldStats([fieldStats(m, null)]).talk).toBeNull();
  });
});

describe("momentsNote (why a read came back empty — counts only)", () => {
  const lines = [{ speaker: "s1" }, { speaker: "s2" }, { speaker: "s1" }];
  it("named rep: counts what the model gave and what the checks kept", () => {
    const raw = { rep_speaker: "A", first_question: 1, pitch_start: 3, objections: [2, 9], close_attempts: [3] };
    expect(momentsNote(raw, parseFieldMoments(raw, lines))).toEqual({ rep: "named", given: 5, kept: 4, shape: "object" });
  });
  it("the model named nothing: rep none, nothing given", () => {
    const raw = { rep_speaker: null, first_question: null, pitch_start: null, objections: [], close_attempts: [] };
    expect(momentsNote(raw, parseFieldMoments(raw, lines))).toEqual({ rep: "none", given: 0, kept: 0, shape: "object" });
  });
  it("the checks dropped what it named: an unknown rep letter and string line numbers show as given > kept", () => {
    const raw = { rep_speaker: "[A]", first_question: "1", pitch_start: null, objections: ["2"], close_attempts: [] };
    expect(momentsNote(raw, parseFieldMoments(raw, lines))).toEqual({ rep: "unmatched", given: 2, kept: 0, shape: "object" });
  });
  it("no moments block at all", () => {
    expect(momentsNote(undefined, null)).toEqual({ rep: "none", given: 0, kept: 0, shape: "missing" });
  });
});
