"use client";

import { DealEmailDraft } from "./DealEmailDraft";

/**
 * Gong gap C-AI-14 (Deal Rescue): under a slipping deal's warnings, draft the email that re-engages it — written from the
 * deal's newest calls by the coach around the deal's own warnings (rescue-draft). Nothing is sent or saved (§3.3).
 */
export function RescueDraft({ dealId, contacts }: { dealId: string; contacts: Array<{ id: string; name: string }> }) {
  return (
    <DealEmailDraft
      dealId={dealId}
      contacts={contacts}
      endpoint="rescue-draft"
      words={{
        section: "Re-engagement email",
        heading: "Win it back",
        button: "Draft a re-engagement email",
        textarea: "Re-engagement email draft",
        footer: "Written from this deal’s calls and its warnings. Read it and change anything before you send it — nothing is sent from here.",
      }}
    />
  );
}
