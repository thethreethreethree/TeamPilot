import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPagedResult } from "@/lib/supabase/paginate";
import { aiFieldsCoach } from "@/lib/claude";
import { CONVERSATION_IS_DATA } from "@/lib/care/toolPrompts";
import { dealCallJustErased } from "./dealEraseWait";
import { isCallErasedRefusal } from "@/lib/coach/erasedRefusal";
import { numberedTranscript } from "@/lib/coach/remote/followThrough";
import { nextState, type CallLines } from "./playbook";
import { AI_FIELDS_SYSTEM, fieldsPrompt, parseFields, replayFields, sameValue, type AiField, type FieldEvent } from "./aiFields";

/**
 * The AI fields' one run (0470; C-AI-09). Given the deal's calls — already opened by whoever runs it through their own
 * access — read the company's list, ask the AI for each field, and store an answer only where it rests on a real line,
 * the field's state allows one (a person's value is never overwritten) and it differs from the answer already there.
 * Every read and write is pinned to the company: the write uses the service role.
 */
export type FillResult = { found: number; of: number; calls: number; setId: string } | "no_fields" | "unchanged" | "suppressed" | "unusable" | "just_erased" | "failed";

type Row = { field_id: string; field_type: FieldEvent["fieldType"]; action: FieldEvent["action"]; value: FieldEvent["value"]; cites: FieldEvent["cites"]; actor_id: string; created_at: string };
export const VALUE_COLS = "field_id, field_type, action, value, cites, actor_id, created_at";
export const toEvent = (r: Row): FieldEvent => ({ fieldId: r.field_id, fieldType: r.field_type, action: r.action, value: r.value, cites: r.cites, actorId: r.actor_id, at: r.created_at });

/** A deal's whole field history, oldest first (no 1,000-row cap: the newest rows are the ones that count). */
export async function readFieldEvents(db: SupabaseClient, companyId: string, prospectId: string): Promise<FieldEvent[] | null> {
  const { data, error } = await fetchAllPagedResult<Row>(
    (f, t) => db.from("deal_ai_field_values").select(VALUE_COLS).eq("company_id", companyId).eq("prospect_id", prospectId).order("id", { ascending: true }).range(f, t),
    { label: "deal AI field values", maxRows: 20_000 },
  );
  return error ? null : ((data ?? []) as Row[]).map(toEvent);
}

/**
 * `unchanged` (C-AI-27, an agent's incremental run): given the field list's id, says whether these exact calls were
 * already read against it — then the AI isn't asked again ("unchanged"). The deal panel's own Fill button leaves it out:
 * a person asking always gets a read.
 */
export async function fillAiFields(admin: SupabaseClient, args: { companyId: string; prospectId: string; actorId: string; calls: CallLines[]; unchanged?: (setId: string) => Promise<boolean> }): Promise<FillResult> {
  const { companyId, prospectId, actorId, calls } = args;
  const { data: set, error: sErr } = await admin.from("deal_ai_fields_current").select("id, fields").eq("company_id", companyId).maybeSingle();
  if (sErr) return "failed";
  if (!set) return "no_fields";
  const fields = set.fields as AiField[];
  if (args.unchanged && (await args.unchanged(String(set.id)))) return "unchanged";
  const events = await readFieldEvents(admin, companyId, prospectId);
  if (!events) return "failed";
  const views = replayFields(events, fields);
  // Inside 15 minutes of an erasure the AI's answers can't be stored (0618): asked before the AI is paid for.
  const justErased = await dealCallJustErased(admin, prospectId);
  if (justErased === null) return "failed";
  if (justErased) return "just_erased";
  const ai = await aiFieldsCoach({ companyId, systemPrompt: AI_FIELDS_SYSTEM + CONVERSATION_IS_DATA, userMessage: fieldsPrompt(fields, calls, numberedTranscript), sessionId: calls[0]!.sessionId });
  if (ai.suppressed) return "suppressed";
  const answers = ai.text.trim() ? parseFields(ai.text, fields, calls) : null;
  if (!answers) return "unusable";
  const found = answers.filter(Boolean).length;
  const rows = answers.flatMap((a, i) => {
    const f = fields[i]!;
    const v = views[i]!;
    if (!a || !nextState(v.state, "ai_suggest")) return [];
    if (v.ai && sameValue(v.ai.value, a.value)) return [];
    return [{ company_id: companyId, prospect_id: prospectId, field_id: f.id, field_type: f.type, action: "ai_suggest", value: a.value, cites: a.cites, actor_id: actorId }];
  });
  if (rows.length) {
    const { error } = await admin.from("deal_ai_field_values").insert(rows);
    if (isCallErasedRefusal(error)) return "just_erased";
    if (error) {
      console.error(`[deal-ai-fields] store failed deal=${prospectId}: ${error.message}`);
      return "failed";
    }
  }
  return { found, of: fields.length, calls: calls.length, setId: String(set.id) };
}
