/**
 * Emails, messages and meetings other tools log on a deal (0438; Engage E28; Gong F4.7). One list of kinds — the
 * table's check, the API's body and the screens' words all come from here. Pure.
 */
export const ACTIVITY_KINDS = ["email_sent", "email_received", "message_sent", "message_received", "meeting_held"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_WORD: Record<ActivityKind, string> = {
  email_sent: "Email sent",
  email_received: "Email received",
  message_sent: "Message sent",
  message_received: "Message received",
  meeting_held: "Meeting held",
};
/** The words for a stored kind; a kind this build doesn't know reads "Activity", never blank. */
export const activityWord = (kind: string): string => (ACTIVITY_WORD as Record<string, string>)[kind] ?? "Activity";
