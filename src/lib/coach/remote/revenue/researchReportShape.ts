/**
 * The research report's shape (C-AI-31 / C-AI-11): the types and the section order, shared by the server (which
 * writes it, researchReport.ts) and the page (which shows, copies and prints it). No server code here.
 */
import type { Cite } from "./playbook";

/** A record line a point rests on: its number as given to the model and its words, kept so the page can show them. */
export type RecordCite = { record: number; text: string };
export type ReportCite = Cite | RecordCite;
export type ReportPoint = { text: string; cites: ReportCite[] };
export type ResearchSection = "summary" | "buyer" | "risks" | "questions" | "next";
export type ResearchReportBody = Record<ResearchSection, ReportPoint[]> & { read: { calls: number; recordLines: number } };

/** The sections in the order the page and the copied text show them, with their headings. */
export const RESEARCH_SECTIONS: Array<{ key: ResearchSection; title: string }> = [
  { key: "summary", title: "Summary" },
  { key: "buyer", title: "What the buyer said" },
  { key: "risks", title: "Risks" },
  { key: "questions", title: "Open questions" },
  { key: "next", title: "Suggested next steps" },
];
/** A stored report body read back, shape-checked: a row that isn't a report is not shown. Pure. */
export function asReport(v: unknown): ResearchReportBody | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!RESEARCH_SECTIONS.every((s) => Array.isArray(o[s.key]))) return null;
  return v as ResearchReportBody;
}
