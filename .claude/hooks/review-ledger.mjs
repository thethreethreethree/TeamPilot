#!/usr/bin/env node
// ============================================================================
// review-ledger.mjs — records that an independent review ACTUALLY happened.
//
// Owner's standing instruction (2026-12-24): every build in this repo is
// inspected and audited by the build-supervisor, and cross-examined by a second
// agent, before it is pushed (a push to main is a deploy). review-gate.mjs
// refuses the push until both are on this ledger.
//
// Two hook events write here:
//   PostToolUse (Agent|Task) — a review agent was LAUNCHED: its type, its
//     description and the agent id the harness returned.
//   SubagentStop             — an agent FINISHED. Matched to its launch by id
//     (or by agent_type when the harness sends it).
//
// Only a FINISHED review counts at the gate: an async agent's launch returns at
// once, and "I started a supervisor" is not "the supervisor looked".
//
// What counts as which:
//   supervisor      — subagent_type "build-supervisor"
//   cross-examiner  — any other agent whose description contains "cross-exam"
//
// The agent never writes this file; review-gate.mjs refuses Write/Edit/Bash
// aimed at it. Same principle as the graphic-inspection ledger: a record the
// agent writes for itself is a record it can write without doing the work.
// ============================================================================
import { updateLedger } from "./review-ledger-io.mjs";

function roleOf(type, description) {
  if (type === "build-supervisor") return "supervisor";
  if (/cross[- ]?exam/i.test(description ?? "")) return "cross-examiner";
  return null;
}

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let p;
  try {
    p = JSON.parse(raw || "{}");
  } catch {
    process.exit(0);
  }
  const now = new Date().toISOString();
  const ev = p.hook_event_name;

  if (ev === "PostToolUse" && (p.tool_name === "Agent" || p.tool_name === "Task")) {
    const type = p.tool_input?.subagent_type ?? "general-purpose";
    const description = p.tool_input?.description ?? "";
    const role = roleOf(type, description);
    if (!role) process.exit(0);
    const resp = typeof p.tool_response === "string" ? p.tool_response : JSON.stringify(p.tool_response ?? "");
    const agentId = (resp.match(/agentId:\s*([a-z0-9]+)/i) ?? resp.match(/"agentId"\s*:\s*"([a-z0-9]+)"/i) ?? [])[1] ?? null;
    // Only a FOREGROUND agent has finished when its launch returns. The launch input says which it was; the response
    // is a structured object whose wording cannot be relied on (a background launch was once read as finished because
    // its response did not carry the words this used to look for, 2026-12-24). Any sign of async → not finished.
    const background = p.tool_input?.run_in_background === true || /async|background/i.test(resp);
    updateLedger((l) => {
      l.launches.push({ at: now, role, type, description, agentId, session: p.session_id ?? null });
      if (!background) l.finished.push({ at: now, role, type, description, agentId, via: "foreground" });
    });
    process.exit(0);
  }

  if (ev === "SubagentStop") {
    updateLedger((l) => {
      // Field names differ between harness versions; record which ones arrived so the match can be checked.
      l.seen.push({ at: now, keys: Object.keys(p).sort().join(",") });
      const agentId = p.agent_id ?? p.agentId ?? null;
      const launch = agentId ? [...l.launches].reverse().find((x) => x.agentId === agentId) : null;
      const type = p.agent_type ?? p.subagent_type ?? launch?.type ?? null;
      const role = launch?.role ?? roleOf(type, "");
      if (role) l.finished.push({ at: now, role, type, description: launch?.description ?? "", agentId, via: "SubagentStop" });
    });
    process.exit(0);
  }
  process.exit(0);
});
process.on("uncaughtException", () => process.exit(0));
