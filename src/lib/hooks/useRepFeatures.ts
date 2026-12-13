"use client";

import { useEffect, useState } from "react";
import { parseRepFeatures, type RepFeature } from "@/lib/coach/remote/repFeatures";

/**
 * Which hidden Remote Sales features this company shows its reps (0497). A failed read shows nothing extra — the
 * hidden state is the default, so a failure never shows a rep something the company hid.
 */
export function useRepFeatures(): RepFeature[] {
  const [shown, setShown] = useState<RepFeature[]>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/coach/remote/settings/rep-features", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { shown: [] }))
      .then((d: { shown?: unknown }) => live && setShown(parseRepFeatures(d.shown)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return shown;
}
