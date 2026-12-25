"use client";

import { DealEmailDraft } from "./DealEmailDraft";

/**
 * Gong gap C-ACCT-08: draft the renewal email on a renewal deal (0479). The draft is written from the deal's newest
 * calls by the coach and shown here for the rep to read, change and send from their own mail — nothing is sent or
 * saved (§3.3). The bell's renewal alert opens the deal this sits on. It is the deal's email draft with its own words
 * (A21: one draft surface, so a new draft keeps the rep's changes here as it does on the others).
 */
export function RenewalDraft({ dealId, closeDate, contacts }: { dealId: string; closeDate: string | null; contacts: Array<{ id: string; name: string }> }) {
  return (
    <DealEmailDraft
      dealId={dealId}
      contacts={contacts}
      endpoint="renewal-draft"
      words={{
        section: "Renewal email",
        heading: `Renewal${closeDate ? ` — ${closeDate}` : ""}`,
        button: "Draft the renewal email",
        textarea: "Renewal email draft",
        footer: "Written from this deal’s calls. Read it and change anything before you send it — nothing is sent from here.",
      }}
    />
  );
}
