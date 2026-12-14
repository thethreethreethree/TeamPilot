import { downloadFile } from "@/lib/http/downloadFile";

/**
 * Download one clip as MP3 in the browser (Gong F9.13): asks the download route to cut it (kind=clip), then saves the
 * file under the server's name. Shared by the call page and the library so both behave the same.
 *
 * Returns null when the file was handed to the browser, or a sentence for the person: the route's own reason when it
 * refused (not a manager, a trimmed stretch, a failed cut), else a generic one.
 */
export function clipDownloadPath(sessionId: string, startMs: number, endMs: number): string {
  return `/api/coach/remote/${encodeURIComponent(sessionId)}/download?kind=clip&start=${Math.round(startMs)}&end=${Math.round(endMs)}`;
}

export function downloadClip(sessionId: string, startMs: number, endMs: number): Promise<string | null> {
  return downloadFile(clipDownloadPath(sessionId, startMs, endMs), "clip.mp3", "Couldn't download the clip.");
}
