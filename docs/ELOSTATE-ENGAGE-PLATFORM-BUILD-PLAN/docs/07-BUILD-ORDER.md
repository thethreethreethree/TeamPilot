# 07 — Build order

| Phase | Builds | You can look at |
|---|---|---|
| E1 | Flows, enrolments, Today's steps, manual email, call outcomes (0377) | Engage → Today |
| E2 | Engage analytics | Engage → Analytics |
| E3 | Public read API, keys, usage | Settings → API keys |
| E4 | MCP server | Claude or ChatGPT connected to EloState |
| E5 | Agents | Agents list with run history |
| E6 | Upload a call by API ("upload calls" key scope, F6.9) | A call made by an outside tool, on the Calls list |
| E7 | People and team stats in the API; the usage report (F31.2, F31.9) | Settings → API keys: usage by route |
| E8 | Agent templates (F27.9) | Engage → Agents: "Start from a template" |
| E9 | On-demand agents (F27.2) | A deal's Ask box offers the company's agents |
| E11 | Meeting prep: a "next call is tomorrow" agent trigger (F13.6) | Engage → Agents: "A deal's next call is tomorrow"; the Meeting prep template |
| E12 | Fill the playbook from each call (F27.10): a "call added to a deal" trigger and a "read the playbook" action | Engage → Agents: the "Fill the playbook from each call" template; the deal's Playbook tab fills itself |
| E13 | Call scores in the public API (F15.19) | `GET /api/v1/scores` from an outside tool |
| E14 | A competitor battlecard from the calls (F13.11) | Market → a competitor's "Battlecard" |
| E15 | Trusted addresses per API key (F33.10) | Settings → API keys: "Only from these addresses" |
| E16 | To-dos, the company library and flows in the public API (F31.3, F24.7) | `GET /api/v1/todos`, `/api/v1/library`, `/api/v1/flows` |
| E17 | API or download? (F34.3) | Settings → API keys: when to use the API and when the win/loss CSV |
| E18 | Deep Ask over more than 10 calls (F13.12) | A deal's or account's Ask box: "Ask all N calls (deep)" |
| E19 | Calls API: filters and one call (F31.1) | `GET /api/v1/calls?since=&until=&repId=`, `GET /api/v1/calls/{id}` (length, deal, talk numbers; no transcript; a hidden call is 404) |
| E20 | Sender placeholders (F24.3, half) | Flow steps: `{my_name}`, `{my_manager}` filled on Today; CC/BCC presets still open (manager emails live in auth) |
| E21 | API reference (F34.2) | Settings → API keys: "API reference (14 endpoints)" — tested against the route files both ways |
| E22 | Coaching API (F31.3, coaching) | `GET /api/v1/coaching?days=7\|30\|90` — per-manager counts by the inbox's rule |
| E23 | More agent templates (F27.1) | lost-deal review, close date in 30 days, brief on every linked call — 9 templates |
| E24 | Agent adds a deal's contacts to a flow (F27.4, add-to-flow half) | 0432 `add_to_flow` {flow, role?}; opted-out people left out (one rule with the enrol route) |
| E25 | Assign and unassign flows through the API (F24.7) | 0433 key scope `flows`; `POST /api/v1/flows` assign / unassign; company flows only; opt-outs refused |
| E26 | Meetings API (F31.4) | 0435 key scope `meetings`; `POST /api/v1/meetings` books or clears a deal's next call (the pipeline's own event) |
| E27 | Shared flows (F24.6) | 0436 a personal flow's owner shares it with teammates (append-only); 0437 a flow stays readable to whoever has people in it, new enrolments need a company, own or shared flow |
| E28 | Digital interactions (F4.7) | 0438 key scope `activities`; `POST /api/v1/activities` logs an email, message or meeting from another tool on a deal (facts only, hashed external id); shown on the account timeline |
| E29 | Replies count against "gone quiet" | 0439 `remote_prospects_current.last_reply_at` (email/message received, meeting held); dealRisk and the gone-quiet agents count the later of last call and last reply |
| E29b | A logged meeting clears a missed booked call | 0440 `remote_prospects_current.last_meeting_at`; dealRisk's missed_next_call counts a meeting held on or after the booked date |
| E28c | Activities in the read API | `GET /api/v1/activities` (read key) and the deals read's lastReplyAt / lastMeetingAt |
| E28d | Activities for AI assistants | MCP `get_deal` returns the deal's latest logged emails, messages and meetings and its last reply / last meeting |
| E30 | Copy the manager on flow emails (F24.3, other half) | Flow editor: an email step can CC or BCC my manager; Today fills it in Open in email, or says why it can't (0441) |
| E31 | Company prompts in Ask (F27.8 skills) | A call's Prompt library: "Your company" lists the instructions managers saved as on-demand agents; picking one fills the box |
| E32 | AI draft of a flow email (F24.1 manual email) | Today: "Draft from the last call" writes the step's email from the deal's newest call; the rep edits it before Open in email |
| E33 | Who was on the call, from the name (F8.3) | A call's "With:" panel: when the customer side is named, "is that <contact>?" — Yes links them; nothing links without it |
| E34 | A logged reply shows on flow steps | Today: a reply or meeting logged on the deal since the flow's last action is said on the step, pointing at "They replied" |
| E35 | Pipeline Ask knows about logged replies | The pipeline Ask box tells the AI each deal's last logged reply or meeting, and picks its 60 deals by most recent contact |
| E36 | Accounts count logged replies | Accounts list: "No call or reply in N days", sorted by latest contact; "replied <date>" beside the last call when newer |
| E37 | Contact taken off the deal | A flow step on Today says when its contact was taken off the deal (the flow isn't ended for it); the rep decides whether to take them out |
| E38 | Only people on the deal go into its flows | The app route and the public API refuse a contact who isn't on the deal now (taken off, or never on), the rule the deal panel and agents already used (onDeal.ts) |
| E39 | Off-deal flows in the deal panel | Under the deal's contacts: who was taken off the deal but is still in a running flow, with "Take out of flow" — the next decision offered where the first was made |
| later | Auto email (needs E1 in 00), dialer (E4 in 00), CRM sync | — |
