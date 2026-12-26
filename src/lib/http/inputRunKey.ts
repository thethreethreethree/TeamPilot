import { stableKey } from "@/lib/http/lostAnswer";

/**
 * A screen's hold key for one paid run, built from the same inputs as the server's claim key (lib/api/webRunKeys), as a
 * short hash: `<prefix>:<length>:<hash>` (review round 51). A screen that held one fixed key kept a stopped run on one
 * input holding the button for a different input the server would take. Inputs that differ only in surrounding spaces
 * share a key, as the server's trimmed key does. Pure; never sent to the server.
 */
export function inputRunKey(prefix: string, parts: unknown[]): string {
  const s = stableKey(parts.map((p) => (typeof p === "string" ? p.trim() : p)));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${prefix}:${s.length}:${h.toString(36)}`;
}
