import { toCsv } from "@/lib/export/toCsv";
import { dayInZone } from "@/lib/datetime/dayOf";

/**
 * Folder usage report (F12.9, 2026-12-06): the company library's "played by N teammates" counts as a download, for a
 * manager. One row per call or clip they can see, with the same numbers the screen shows — counts only, never who.
 * The customer's label is left out on purpose: a downloaded file can't be reached by legal erasure (CLAUDE.md §3.1.1),
 * so the report carries no customer words. Built through toCsv (formula-safe). Pure.
 */
export type UsageItem = {
  folderName: string;
  repName: string | null;
  channel: string | null;
  clip: { title: string } | null;
  addedByName: string | null;
  callStartedAt?: string | null;
  heardBy?: number | null;
};

export const USAGE_COLUMNS = ["Folder", "Rep", "Channel", "Call or clip", "Call date", "Added by", "Teammates who played it"] as const;

/** True only when every row has a count — a failed count read (null) must not download as zeros. */
export function usageReady(items: ReadonlyArray<UsageItem>): boolean {
  return items.length > 0 && items.every((i) => typeof i.heardBy === "number");
}

/** timeZone: the company's (review 2026-12-20) — a call is dated on its day there, not the UTC day; null is UTC. */
export function folderUsageCsv(items: ReadonlyArray<UsageItem>, timeZone: string | null = null): string {
  if (!usageReady(items)) throw new Error("usage counts are not loaded");
  const rows = [...items]
    .sort((a, b) => a.folderName.localeCompare(b.folderName) || (b.heardBy ?? 0) - (a.heardBy ?? 0))
    .map((i) => ({
      Folder: i.folderName,
      Rep: i.repName ?? "",
      Channel: i.channel ?? "",
      "Call or clip": i.clip ? `Clip: ${i.clip.title}` : "Whole call",
      "Call date": i.callStartedAt ? dayInZone(i.callStartedAt, timeZone) : "",
      "Added by": i.addedByName ?? "",
      "Teammates who played it": i.heardBy as number,
    }));
  return toCsv(rows, [...USAGE_COLUMNS]);
}

/** Browser only: saves the report as library-usage-<date>.csv. Kept here so the file is only ever made by toCsv. */
export function downloadFolderUsage(items: ReadonlyArray<UsageItem>, timeZone: string | null = null): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([folderUsageCsv(items, timeZone)], { type: "text/csv;charset=utf-8" }));
  a.download = `library-usage-${dayInZone(new Date().toISOString(), timeZone)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
