"use client";

import { createContext, useContext } from "react";

/**
 * Is this account confined to Remote Sales (a remote_sales module lock, 0586)? The Remote Sales shell provides it, so a
 * page inside the module can tell that a hop to another module would only be redirected back here. The session page
 * uses it: an in-person call moves itself to Sales Coach, which for a confined account the middleware sends straight
 * back to the Remote Sales call page, round and round (cross-examination 2026-12-24, C1).
 */
export const RemoteConfinedContext = createContext(false);

export function useRemoteConfined(): boolean {
  return useContext(RemoteConfinedContext);
}
