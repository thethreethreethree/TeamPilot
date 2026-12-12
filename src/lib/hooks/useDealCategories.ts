"use client";

import { useEffect, useState } from "react";
import { DEFAULT_CATEGORY_LIST, parseCategoryList, type CategoryDef } from "@/lib/coach/remote/revenue/dealCategory";

/**
 * The company's forecast categories (0462) for the pipeline screens: the deal board and the deal panel read the same
 * list. Fetched per screen (no cross-sign-in cache to go stale); saving the list fires CATEGORIES_CHANGED, and every
 * screen using this hook reads it again. Until loaded, and if the read fails, the four base categories — with
 * `failed` set so a screen can say so.
 */
export const CATEGORIES_CHANGED = "deal-categories-changed";
type State = { categories: CategoryDef[]; failed: boolean; loaded: boolean };

export function useDealCategories(): State {
  const [state, setState] = useState<State>({ categories: DEFAULT_CATEGORY_LIST, failed: false, loaded: false });
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/coach/remote/deal-categories", { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          const list = parseCategoryList(((await r.json()) as { categories?: unknown }).categories);
          if (!list) throw new Error("unreadable");
          if (live) setState({ categories: list, failed: false, loaded: true });
        })
        .catch(() => live && setState((s) => ({ ...s, failed: true, loaded: true })));
    void load();
    const on = () => void load();
    window.addEventListener(CATEGORIES_CHANGED, on);
    return () => {
      live = false;
      window.removeEventListener(CATEGORIES_CHANGED, on);
    };
  }, []);
  return state;
}
