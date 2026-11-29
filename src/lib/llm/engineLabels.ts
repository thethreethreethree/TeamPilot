/**
 * What each AI engine is called on the AI usage meter (RSS Phase 12; Gong F28.1). An engine is the attribution every
 * model call carries into the ledger (ai_usage.engine). Our names, in the product's words. A test fails when the code
 * attributes a call to an engine with no name here, so the meter never shows a raw id for a new feature.
 */
export const ENGINE_LABEL: Record<string, string> = {
  pitch_score: "Scoring calls",
  stt_batch: "Transcribing recordings",
  stt_retranscribe: "Re-transcribing recordings",
  stt_recovery: "Recovering transcripts",
  stt_meeting: "Transcribing meetings",
  classify_turn_speaker: "Telling speakers apart",
  live_sales_cue: "Live cues on sales calls",
  live_meeting_cue: "Live cues in meetings",
  copilot: "Copilot",
  coach_extension_suggest: "Browser extension suggestions",
  rss_ask_coach: "Ask about calls",
  rss_mcp_ask: "Ask from other AI tools (MCP)",
  rss_call_brief: "Call briefs",
  rss_custom_brief: "Custom briefs",
  rss_deal_brief: "Deal briefs",
  rss_deal_review: "Deal reviews",
  rss_day_plan: "Day plans",
  rss_follow_through: "Follow-through from calls",
  rss_followup_draft: "Follow-up drafts",
  rss_scenario_draft: "Practice scenarios",
  rss_smart_trackers: "Smart trackers",
  rss_topic_groups: "Topic groups",
  rss_topic_sections: "Topic sections",
  doorlog_analyze: "Door log analysis",
  doorlog_rollup: "Door log summaries",
  chat_guide: "Chat guidance",
  chat_summarize: "Chat summaries",
  chat_similar: "Similar chats",
  chat_formulate: "Message drafting",
  care_copilot: "Care copilot",
  generate_care_reply: "Care replies",
  ai_briefing: "AI briefing",
  brain_learn: "Learning from your team",
  generate_daily_questions: "Daily questions",
  propose_coach_patterns: "Coaching patterns",
  propose_decision_dialogue: "Decision dialogue",
  diagnosis_outside_view: "Diagnosis: outside view",
  diagnosis_ripple_trace: "Diagnosis: ripple trace",
  spawn_task: "Task suggestions",
  unattributed: "Other",
};

/** An engine's name; a raw id made readable only as a last resort (the test keeps this from happening). */
export const engineLabel = (engine: string) => ENGINE_LABEL[engine] ?? engine.replace(/^rss_/, "").replace(/_/g, " ");
