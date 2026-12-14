/**
 * Download a file a route answers with, in the browser, without leaving the page.
 *
 * A plain link to the route navigated the tab there: when the route refused (not a manager, a failed read) the person
 * was taken off the app to a raw `{"error": ...}` page, and the export menu had already said "Export started" (review
 * 2026-12-15). This reads the answer first: a refusal comes back as the route's own sentence, a file is handed to the
 * browser under the server's name.
 *
 * Returns null when the file was handed over, or a sentence for the person.
 */
export async function downloadFile(url: string, fallbackName: string, failText = "Couldn't download that."): Promise<string | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      return j.error ?? failText;
    }
    const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
    const href = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return null;
  } catch {
    return "Couldn't reach the server.";
  }
}
