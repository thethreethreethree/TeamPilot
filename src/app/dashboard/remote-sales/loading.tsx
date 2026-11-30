import { Loader2 } from "lucide-react";

/**
 * Remote Sales' loading screen (founder edits 2026-11-30, E7): a tab switch shows this at once — the tab underline moves
 * and the page's frame stays — instead of holding the old page for a second while the server answers.
 */
export default function RemoteSalesLoading() {
  return (
    <p className="flex items-center gap-2 p-6 text-xs text-muted" role="status">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading…
    </p>
  );
}
