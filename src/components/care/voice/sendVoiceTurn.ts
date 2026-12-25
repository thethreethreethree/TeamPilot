import { answerMayHaveLanded } from "@/lib/http/fetchJson";
import { KEPT_NO_REPLY, readBackSent, saidSaved } from "@/lib/care/sendReadBack";
import type { ReturnedMessage } from "./useVoiceMode";

export type VoiceTurnResult =
  | { replied: true; messages: ReturnedMessage[]; aiReplyText: string; handedOff: boolean; freshHandoff: boolean }
  | { replied: false };

/** Said when the words were not kept, or when it is not known whether they were. */
export const VOICE_NOT_SENT = "Couldn't send to Jeff. Try again.";
export const VOICE_MAY_HAVE_SENT = "The server did not answer, so what you said may have been sent. Check the conversation before saying it again.";
export const VOICE_CUT_OFF = "What you said was sent, but the answer was cut off. The conversation will show the reply.";

/**
 * One voice turn's message: posted to the same route as a typed message (Jeff's brain runs unchanged), and settled the
 * way the typed send settles (A21: one feature, one behaviour). No answer, or a gateway page with no sentence, can come
 * after the words were saved (the route answers 500 saved:true then), so the thread is read back: a saved turn is never
 * called a failure and repeated, which saved it twice and paid for a second reply (supervisor round 29). A refusal in
 * the route's words is said as it is. replied:false means the caller re-arms without playing anything.
 */
export async function sendVoiceTurn(o: {
  conversationId: string;
  sessionToken: string;
  transcript: string;
  tempId: string;
  copiesBefore: number | null;
  onMessagesReturned: (messages: ReturnedMessage[]) => void;
  onRemoveOptimistic: (tempId: string) => void;
  onError: (msg: string) => void;
  onNotice?: (msg: string) => void;
}): Promise<VoiceTurnResult> {
  // answered: a 2xx whose body was cut off, so the words were saved and the thread as read already holds any reply.
  // saved: the route said the words were saved, which holds even when the thread cannot be read back (saidSaved).
  const settle = async (answered: boolean, saved = false): Promise<VoiceTurnResult> => {
    const { kept, messages: list } = await readBackSent<ReturnedMessage>(o.conversationId, o.sessionToken, o.transcript, o.copiesBefore);
    if (list) o.onMessagesReturned(list);
    else if (!answered && !saved) o.onRemoveOptimistic(o.tempId);
    if (answered) {
      if (!list) o.onError(VOICE_CUT_OFF);
    } else if (kept || saved) o.onNotice?.(KEPT_NO_REPLY);
    else o.onError(kept === false ? VOICE_NOT_SENT : VOICE_MAY_HAVE_SENT);
    return { replied: false };
  };
  let res: Response;
  try {
    res = await fetch(`/api/care/conversations/${o.conversationId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-care-session": o.sessionToken },
      body: JSON.stringify({ body: o.transcript, medium: "voice" }),
    });
  } catch {
    return settle(false);
  }
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: unknown } | null;
    if (answerMayHaveLanded(res.status, j)) return settle(false, saidSaved(j));
    // A refusal in the route's own words ("This conversation is closed."): nothing was saved.
    const said = typeof j?.error === "string" && j.error.trim() ? j.error.trim().slice(0, 200) : null;
    o.onError(said ?? VOICE_NOT_SENT);
    o.onRemoveOptimistic(o.tempId);
    return { replied: false };
  }
  // A 2xx saved the words even when its body is cut off: the thread is read back rather than parsed into a throw.
  const data = (await res.json().catch(() => null)) as { messages?: unknown; aiResponding?: unknown; handoff?: unknown } | null;
  if (!data || typeof data !== "object" || !Array.isArray(data.messages)) return settle(true);
  const messages = data.messages as ReturnedMessage[];
  o.onMessagesReturned(messages);
  const lastAi = [...messages].reverse().find((m) => m.authorType === "ai");
  return { replied: true, messages, aiReplyText: lastAi?.body ?? "", handedOff: data.aiResponding === false, freshHandoff: data.handoff === true };
}
