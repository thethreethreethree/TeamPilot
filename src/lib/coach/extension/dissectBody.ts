import { z } from "zod";

/**
 * The body of POST /api/coach/extension/dissect (Prospect Intel in the Sales Coach extension).
 *
 * `lastSpeaker` is accepted and not used (2026-12-15). The extension's background worker forwards it on EVERY tool
 * call whenever the page reader knew who spoke last (extension-sales/background.js, the "sales-tool" relay), and
 * this body was strict with `conversation` alone — so on the sites where the reader works best, Prospect Intel was
 * refused with a 400 and the rep saw an error. Accepting it here fixes every installed copy at once; installs are
 * unpacked and do not update themselves.
 */
export const DissectBody = z
  .object({
    conversation: z.string().min(1).max(20_000),
    lastSpeaker: z.enum(["agent", "customer", "unknown"]).optional(),
  })
  .strict();
