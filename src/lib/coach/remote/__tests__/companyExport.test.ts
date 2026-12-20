import { describe, it, expect } from "vitest";
import { callFileBase, callsCsv, exportCursorOf, exportReadme, parseExportCursor, recordingsCsv, transcriptFileText, type ExportedCall } from "../companyExport";

/** The company export (C-SEC-26): file names, the page cursor, and the three files built from the calls. Pure. */
const ID = "0f9c2a8e-1111-4222-8333-444455556666";
const call = (over: Partial<ExportedCall> = {}): ExportedCall => ({
  id: ID,
  startedAt: "2026-12-18T10:00:00.000+00:00",
  endedAt: "2026-12-18T10:30:00.000+00:00",
  channel: "phone",
  rep: "Dana",
  clientLabel: "Acme Co",
  outcome: null,
  dealId: null,
  transcript: "Acme Co — 2026-12-18\n\nRep: hi\n",
  recording: { url: "https://signed.example/a" },
  ...over,
});

describe("transcriptFileText", () => {
  it("times each line from the audio clock and names the speakers", () => {
    const t = transcriptFileText({
      clientLabel: "Acme",
      startedAt: "2026-11-20T10:00:00Z",
      audioStartedAt: "2026-11-20T10:00:10Z",
      lines: [
        { speaker: "agent", text: "Hi there", spokenAt: "2026-11-20T10:00:15Z" },
        { speaker: "customer", text: "Hello", spokenAt: "2026-11-20T10:01:20Z" },
        { speaker: "unknown", text: "mm", spokenAt: null },
      ],
    });
    expect(t).toBe("Acme — 2026-11-20\n\n[0:05] Rep: Hi there\n[1:10] Customer: Hello\nUnclear: mm\n");
  });
  it("names an unlabelled call 'Call'", () => {
    expect(transcriptFileText({ clientLabel: null, startedAt: "2026-11-20T10:00:00Z", audioStartedAt: null, lines: [] }).startsWith("Call — 2026-11-20")).toBe(true);
  });
});

describe("callFileBase", () => {
  it("is date, a safe client name and the id's first 8 characters", () => {
    expect(callFileBase({ id: ID, startedAt: "2026-12-18T10:00:00Z", clientLabel: "Acme / Co: West" })).toBe("2026-12-18-Acme_Co_West-0f9c2a8e");
  });
  it("falls back to 'call' for an empty or unsafe label", () => {
    expect(callFileBase({ id: ID, startedAt: "2026-12-18T10:00:00Z", clientLabel: "///" })).toBe("2026-12-18-call-0f9c2a8e");
    expect(callFileBase({ id: ID, startedAt: "2026-12-18T10:00:00Z", clientLabel: null })).toBe("2026-12-18-call-0f9c2a8e");
  });
});

describe("the page cursor", () => {
  it("round-trips a call's start and id", () => {
    const c = exportCursorOf({ startedAt: "2026-12-18T10:00:00.123+00:00", id: ID });
    expect(parseExportCursor(c)).toEqual({ startedAt: "2026-12-18T10:00:00.123+00:00", id: ID });
  });
  it("no cursor is the first page; anything else malformed is refused", () => {
    expect(parseExportCursor(null)).toBeNull();
    expect(parseExportCursor("")).toBeNull();
    expect(parseExportCursor("2026-12-18T10:00:00Z")).toBe("bad");
    expect(parseExportCursor(`2026-12-18T10:00:00Z|${ID},id.gt.0`)).toBe("bad");
    expect(parseExportCursor(`not-a-date|${ID}`)).toBe("bad");
    expect(parseExportCursor(`2026-12-18T10:00:00Z")|${ID}`)).toBe("bad");
  });
});

describe("the files", () => {
  const calls = [
    call({ score: { total: 82.5, band: "Strong", counted: true } }),
    call({ id: "1f9c2a8e-1111-4222-8333-444455556666", clientLabel: "=HYPERLINK(1)", transcript: null, recording: { none: "trimmed" } }),
    call({ id: "2f9c2a8e-1111-4222-8333-444455556666", recording: { none: "no recording" } }),
    call({ id: "3f9c2a8e-1111-4222-8333-444455556666", recording: { none: "link failed" } }),
  ];
  it("calls.csv has a row per call, says where each transcript and recording is, and guards formulas", () => {
    const csv = callsCsv(calls);
    const rows = csv.trim().split("\r\n");
    expect(rows[0]).toBe("call_id,started_at,ended_at,channel,rep,client,outcome,deal_id,pitch_score,score_band,score_counted,transcript_file,recording");
    expect(rows[1]).toContain(",82.5,Strong,yes,");
    expect(rows).toHaveLength(5);
    expect(rows[1]).toContain("transcripts/2026-12-18-Acme_Co-0f9c2a8e.txt");
    expect(rows[1]).toContain("Linked in recordings.csv");
    expect(rows[2]).toContain("'=HYPERLINK(1)");
    expect(rows[2]).toContain("Has a trimmed section");
    expect(rows[3]).toContain("No recording kept");
    expect(rows[4]).toContain("Couldn't make a link");
  });
  it("recordings.csv lists only the calls with a link, with the expiry", () => {
    const rows = recordingsCsv(calls, "2026-12-21T10:00:00.000Z").trim().split("\r\n");
    expect(rows).toEqual(["call_id,file,link,link_expires", `${ID},2026-12-18-Acme_Co-0f9c2a8e,https://signed.example/a,2026-12-21T10:00:00.000Z`]);
  });
  it("the README counts what is in the file and names what was left out", () => {
    const r = exportReadme({ company: "Acme", at: "2026-12-20T10:00:00Z", calls, expiresAt: "2026-12-21T10:00:00Z" });
    expect(r).toContain("for Acme on 2026-12-20");
    expect(r).toContain("4 calls");
    expect(r).toContain("3 transcripts");
    expect(r).toContain("1 recording link.");
    expect(r).toContain("until 2026-12-21T10:00:00Z");
    expect(r).toContain("Calls hidden from you");
    expect(r).toContain("1 recording has a trimmed section");
    expect(r).toContain("1 recording link couldn't be made");
  });
  it("the README leaves out lines that have nothing to report", () => {
    const r = exportReadme({ company: null, at: "2026-12-20T10:00:00Z", calls: [call()], expiresAt: "x" });
    expect(r).not.toContain("trimmed section, so");
    expect(r).not.toContain("couldn't be made");
    expect(r).toContain("1 call,");
  });
});
