"use client";

import { DealEmailDraft } from "./DealEmailDraft";

/**
 * Gong gap C-AI-47 (Gong Assist's pre-meeting email): with a call booked, draft the note that confirms it and proposes
 * an agenda from the deal's calls (pre-meeting-draft). Nothing is sent or saved (§3.3); the calendar file is beside it.
 */
export function PreMeetingDraft({ dealId, contacts }: { dealId: string; contacts: Array<{ id: string; name: string }> }) {
  return (
    <DealEmailDraft
      dealId={dealId}
      contacts={contacts}
      endpoint="pre-meeting-draft"
      words={{
        section: "Pre-meeting email",
        heading: "Before the call",
        button: "Draft a pre-meeting email",
        textarea: "Pre-meeting email draft",
        footer: "Written from this deal’s calls, with the booked time. Read it and change anything before you send it — nothing is sent from here.",
      }}
    />
  );
}
