import { droppedLinks, newLinks } from "@/lib/text/links";

/**
 * Engage E32 (Gong F24.1 manual email: AI follow-up drafts). The question asked of the deal's newest call to draft one
 * flow email step, and the cleanup of the answer into email text. Pure, so the who-writes-to-whom anchor (A39) and the
 * citation stripping are tested.
 */
/** Collateral sent on this deal that someone opened (C-ENG-20, 2026-12-26): its name and when it was last opened. */
export type OpenedCollateral = { name: string; lastOpen: string };
/** At most this many opened pieces go into a draft's question, most recently opened first. */
export const DRAFT_OPENED_MAX = 5;

/**
 * The opened pieces as the question's engagement line, or null with none. Names are the company's own words and are
 * quoted as data; dates are the day only (C-ENG-20, 2026-12-26). Opens are counted per link on the deal, not per person,
 * so the line never says the person written to opened it (cross-exam round 53).
 */
export function openedLine(opened: ReadonlyArray<OpenedCollateral>): string | null {
  const list = [...opened].sort((a, b) => Date.parse(b.lastOpen) - Date.parse(a.lastOpen)).slice(0, DRAFT_OPENED_MAX);
  if (!list.length) return null;
  const items = list.map((o) => `${JSON.stringify(o.name)} (last opened ${o.lastOpen.slice(0, 10)})`).join(", ");
  return [
    `Someone on the customer's side opened this collateral, sent on this deal in an earlier email: ${items}. It may not have been the person you are writing to, and it was not said on the call.`,
    `You may offer help with one of these pieces, such as answering questions on it. Never say or hint that anyone was seen opening it, who, when, or how often.`,
  ].join("\n");
}

export function draftQuestion(p: { contactName: string | null; contactTitle: string | null; subject: string; text: string; opened?: ReadonlyArray<OpenedCollateral> }): string {
  const to = p.contactName ? `${p.contactName}${p.contactTitle ? ` (${p.contactTitle})` : ""}` : "the customer";
  const engaged = openedLine(p.opened ?? []);
  return [
    `Write the email for this step of a follow-up flow.`,
    `You are writing AS the rep (the person who sends and signs it) TO ${to}, who is the customer on this call — never to the rep.`,
    `Start from the flow's template and keep its purpose:`,
    `Subject: ${p.subject}`,
    `Template text:\n${p.text || "(none)"}`,
    `Use only what was said on this call: what was agreed, the customer's own words about their needs or concerns, and the next step with any date said. Never invent a price, date, name or promise.`,
    ...(engaged ? [engaged] : []),
    `Keep every link in the template text exactly as written (for example a booking link), and add no other link.`,
    `Under 150 words. Reply with the email text only — no subject line, no notes to me. Cite the lines you used as usual.`,
  ].join("\n");
}

/** The answer as email text: citation marks like [12] or [3, 4] removed, spacing tidied. */
export function draftText(answer: string): string {
  return answer
    .replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * The draft's links against the template's (links.ts): a link the template doesn't hold is refused (null), never sent
 * under the rep's name; a template link the AI dropped is put back on its own line, so a booking link survives. Pure.
 */
export function draftWithLinks(draft: string, templateText: string): string | null {
  if (newLinks(draft, templateText).length) return null;
  const missing = droppedLinks(draft, templateText);
  return missing.length ? `${draft}\n\n${missing.join("\n")}` : draft;
}
