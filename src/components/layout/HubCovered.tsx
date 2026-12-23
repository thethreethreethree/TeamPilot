"use client";

import { createContext, useContext } from "react";

/**
 * Is a full-screen module shell covering the hub here? Sales Coach routes always are (the TopBar knows them by path);
 * Remote Sales is when the account is locked to a module (0586). The TopBar reads it: its menu button opens the hub
 * sidebar, which sits under the covering shell, so the button did nothing; and the theme switch that sidebar held was
 * out of reach (supervisor 2026-12-24). Provided by the Remote Sales shell when locked.
 */
export const HubCoveredContext = createContext(false);

export function useHubCovered(): boolean {
  return useContext(HubCoveredContext);
}
