/**
 * The public API reference (F34.2, 2026-12-06): every endpoint under /api/v1 and what it takes, in one list. The API
 * keys panel renders it; apiReference.test.ts fails if a route file under src/app/api/v1 (or one of its methods) is
 * missing here, or if an entry here has no route — so the reference can't drift from the code. Pure data.
 */
export type ApiScope = "read" | "upload" | "flows" | "meetings" | "activities";
export type ApiEndpoint = { method: "GET" | "POST"; path: string; scope: ApiScope; what: string; params?: string };

const PAGED = "?limit (1–100, default 50), ?page (0–100,000)";
/** Lists that also take a cursor (review 2026-12-14): `next` in the answer, sent back as ?cursor, never repeats a row. */
const CURSORED = "?limit (1–100, default 50), ?page (0–100,000), or ?cursor (the previous answer's `next`: reads on without repeating a row while the list grows)";

export const API_REFERENCE: readonly ApiEndpoint[] = [
  { method: "GET", path: "/api/v1/deals", scope: "read", what: "Deals: name, status, stage, amount, close date, next call, last call, last reply and last meeting logged by other tools, account, rep.", params: CURSORED },
  { method: "GET", path: "/api/v1/accounts", scope: "read", what: "Accounts: name and when added.", params: CURSORED },
  { method: "GET", path: "/api/v1/contacts", scope: "read", what: "Contacts: name, title, account, email, phone.", params: CURSORED },
  { method: "GET", path: "/api/v1/users", scope: "read", what: "People: name, role, status, manager.", params: CURSORED },
  { method: "GET", path: "/api/v1/calls", scope: "read", what: "Phone and video calls, newest first: rep, channel, start, end, outcome. Calls with an active hide are left out; read on while `more` is true.", params: `${PAGED}, ?since, ?until (ISO times on the call's start; until is exclusive), ?repId` },
  { method: "GET", path: "/api/v1/calls/{id}", scope: "read", what: "One call: the list's fields plus length, linked deal and talk numbers from the latest transcript. A hidden or unknown call is 404." },
  { method: "POST", path: "/api/v1/meetings", scope: "meetings", what: "Book a deal's next call: {dealId, date: \"YYYY-MM-DD\", time?: \"HH:MM\" (the rep's local time)} → {ok, nextCall}; date null clears it. The same next call the pipeline shows." },
  { method: "GET", path: "/api/v1/activities", scope: "read", what: "Emails, messages and meetings logged on deals, newest logged first: deal, kind, when it happened, the tool, when it was logged. Facts only.", params: PAGED },
  { method: "POST", path: "/api/v1/activities", scope: "activities", what: "Log an email, message or meeting from another tool on a deal: {dealId, kind (email_sent | email_received | message_sent | message_received | meeting_held), occurredAt (ISO time with offset), source (the tool's name), externalId?, contactId? (the EloState contact it was with)} → 201 {ok}; the same externalId again → 200 {ok, duplicate: true}. Facts only — no subject or body is accepted. Shows on the account's timeline. An email or message received with a contactId ends that person's running flows on the deal as replied → {ok, flowsStopped}." },
  { method: "POST", path: "/api/v1/flows", scope: "flows", what: "Put a contact of one of your deals into a company flow as the deal's rep — {action: \"assign\", flowId, dealId, contactId} → {id} — or take them out: {action: \"unassign\", enrolmentId}. Someone who asked not to be contacted, or who isn't on that deal now, is refused (409). Steps become the rep's tasks; nothing is sent to the customer." },
  { method: "POST", path: "/api/v1/calls", scope: "upload", what: "Upload a recording for one of your reps: multipart with file, repId, channel (phone | video), optional startedAt and title — or JSON for a signed upload of a large file. Send an Idempotency-Key header to make retries safe. The rep confirms consent before it is scored." },
  { method: "POST", path: "/api/v1/calls/{id}/finalize", scope: "upload", what: "After PUTting a large file to the signed upload: {path} attaches it to the call, ends and transcribes it." },
  { method: "GET", path: "/api/v1/scores", scope: "read", what: "Call scores: the verdict and each item's grade and points — no transcript, audio, evidence or reasons. Only scores the key's maker may see under each scorecard's visibility setting.", params: PAGED },
  { method: "GET", path: "/api/v1/stats", scope: "read", what: "Per rep and team: calls and talk numbers (talk share, longest monologue, customer story, interactivity, patience, questions).", params: "?days (7, 30 or 90; default 30)" },
  { method: "GET", path: "/api/v1/coaching", scope: "read", what: "Coaching per manager: feedback given, calls with feedback, calls with a comment sent to the rep, calls where they changed a score, calls coached in person — the same rule as the app's coaching inbox. Counts only.", params: "?days (7, 30 or 90; default 30)" },
  { method: "GET", path: "/api/v1/todos", scope: "read", what: "Deals' to-dos: title, status, due date, assignee; deleted ones left out.", params: PAGED },
  { method: "GET", path: "/api/v1/library", scope: "read", what: "Company library folders and their calls; archived folders, removed items and hidden calls left out; no notes.", params: PAGED },
  { method: "GET", path: "/api/v1/flows", scope: "read", what: "Engage flows and their enrolments.", params: PAGED },
  { method: "GET", path: "/api/v1/audit", scope: "read", what: "The audit log, newest first — only while the key's maker is still a company admin. Free text and secrets are removed.", params: "?limit, ?before (an id from the last page's `next`)" },
];

export const API_RULES =
  "Send Authorization: Bearer els_… . A key reads your whole company, 3 requests a second and 10,000 a day; 401 = no key, a revoked key, or a key whose maker has left the team, 403 = the key lacks that scope or the address isn't trusted, 429 = over a limit. No transcripts or audio leave through the API.";
