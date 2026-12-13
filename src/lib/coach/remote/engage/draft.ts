import { droppedLinks, newLinks } from "@/lib/text/links";

/**
 * Engage E32 (Gong F24.1 manual email: AI follow-up drafts). The question asked of the deal's newest call to draft one
 * flow email step, and the cleanup of the answer into email text. Pure, so the who-writes-to-whom anchor (A39) and the
 * citation stripping are tested.
 */
export function draftQuestion(p: { contactName: string | null; contactTitle: string | null; subject: string; text: string }): string {
  const to = p.contactName ? `${p.contactName}${p.contactTitle ? ` (${p.contactTitle})` : ""}` : "the customer";
  return [
    `Write the email for this step of a follow-up flow.`,
    `You are writing AS the rep (the person who sends and signs it) TO ${to}, who is the customer on this call — never to the rep.`,
    `Start from the flow's template and keep its purpose:`,
    `Subject: ${p.subject}`,
    `Template text:\n${p.text || "(none)"}`,
    `Use only what was said on this call: what was agreed, the customer's own words about their needs or concerns, and the next step with any date said. Never invent a price, date, name or promise.`,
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
