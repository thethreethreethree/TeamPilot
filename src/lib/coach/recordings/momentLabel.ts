import { formatInTimeZone } from "@/lib/datetime/format";
import type { KeyMoment } from "./keyMoments";

/**
 * A moment's label as a screen shows it. A comment's date is added HERE, in the browser, from its instant: the server
 * used to write "Comment · <date>" itself, in its own zone (UTC), so a note left on a US evening read as the next day
 * (review 2026-12-15). Its own module so a screen can use it without bundling the rubric registry keyMoments reads.
 */
export function momentLabel(m: Pick<KeyMoment, "label" | "createdAt">): string {
  const day = m.createdAt ? formatInTimeZone(m.createdAt, undefined, "date") : "";
  return day ? `${m.label} · ${day}` : m.label;
}
