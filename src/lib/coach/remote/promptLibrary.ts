/**
 * Ask Coach prompt library (2026-11-23; gong.io capture M36 "AI prompt library", graded LACK). Ready-made questions
 * for the two Ask boxes — one call, and the whole pipeline — written for ELOSTATE's own data (our wording, not
 * Gong's). Picking one FILLS the box; the person edits it and presses Ask themselves (§3.3: they stay the author of
 * the question). Every prompt asks only for what the data behind that box holds: a call's transcript, its score and
 * coaching notes; or the pipeline's stages, amounts, next calls, to-dos, risk and latest call summaries.
 */
export type PromptScope = "call" | "pipeline" | "accounts" | "calls";
export type LibraryPrompt = { id: string; group: string; title: string; text: string };

const CALL: LibraryPrompt[] = [
  { id: "c-coach", group: "Coach me", title: "What to keep and what to change", text: "Coach me on this call: two things I did well, the one moment that cost me most, and what I should say next time instead. Quote the lines." },
  { id: "c-practice", group: "Coach me", title: "One skill to practice", text: "From this call, pick the single skill that would most change my results and give me a short exercise to practice it before my next call." },
  { id: "c-objection", group: "Coach me", title: "Objections, handled or not", text: "List every objection the customer raised, quote it, and say whether I answered the real concern or talked past it. Suggest a better reply for the weakest one." },
  { id: "c-questions", group: "Coach me", title: "Questions I didn't ask", text: "What did I fail to find out on this call that I needed to know? Give me the questions I should have asked, in the order I should ask them next time." },
  { id: "c-signals", group: "Read the buyer", title: "Buying signals", text: "What did the customer say that shows real intent, urgency, budget or timing? Quote each line, say who said it, and rate how strong it is." },
  { id: "c-decider", group: "Read the buyer", title: "Who decides", text: "Based only on what was said, who makes the decision and who else is involved? If it wasn't said, tell me it's unknown and what to ask." },
  // C-AI-57 (Gong's Customer & Market Intelligence prompts): the customer's own words, for messaging.
  { id: "c-voice", group: "Read the buyer", title: "Their words for the problem", text: "How does the customer describe their problem, needs and goals in their own words? Quote the phrases they use, which are the words to reuse in our messaging, and note any word or idea they pushed back on." },
  { id: "c-competitor", group: "Read the buyer", title: "Other options they mentioned", text: "Did the customer mention another provider, a current solution or doing nothing? Quote it and tell me how I responded." },
  { id: "c-commitments", group: "After the call", title: "Who promised what", text: "List every commitment made on this call — by me or the customer — with who owns it and any date mentioned. Don't add anything that wasn't said." },
  { id: "c-followup", group: "After the call", title: "Draft my follow-up", text: "Write a short follow-up message to the customer from this call: what we agreed, the next step and the date. Only include what was actually said." },
  { id: "c-summary", group: "After the call", title: "Summary for my manager", text: "Summarize this call for my manager in five lines: where the deal stands, the main risk, what the customer wants, and the agreed next step." },
  // C-AI-51 (Gong's Messaging & Business Cases prompts) and C-AI-52 (Meetings & Sales Execution: mutual action plan).
  { id: "c-business-case", group: "After the call", title: "Business case in their words", text: "From this call only, write a short business case in the customer's terms: the problem they described, what it costs them today, what they want instead and by when. Quote each point. Where they gave no number, say it is unknown; don't estimate one." },
  { id: "c-touches", group: "After the call", title: "Three follow-up touches", text: "Write three short follow-up messages for after this call: the next day, a week later and two weeks later. Build each on something the customer actually said, give each one clear ask, and don't add facts that weren't said." },
  { id: "c-plan", group: "After the call", title: "Mutual action plan", text: "Turn this call into a mutual action plan: each step to a decision, who owns it on their side and on ours, and any date that was said. Mark steps nobody agreed to as proposed, and list what we still need to agree." },
  { id: "c-close", group: "After the call", title: "Raise the chance of closing", text: "What are the three things I should do before the next call to make this deal more likely to close, and why each one matters?" },
];

const PIPELINE: LibraryPrompt[] = [
  { id: "p-risk", group: "This week", title: "Deals at risk", text: "Which deals are at risk of slipping, why, and what is the one thing to do on each this week? Start with the biggest." },
  { id: "p-first", group: "This week", title: "What to do first", text: "Looking at my whole pipeline, what should I do first this week and in what order? Keep it to five actions." },
  { id: "p-nocall", group: "This week", title: "No next call booked", text: "Which open prospects have no next call booked or a booked date that already passed? Suggest how to re-open each one." },
  { id: "p-todos", group: "This week", title: "Overdue to-dos", text: "Which prospects have overdue to-dos, and which of those deals is most at risk because of it?" },
  { id: "p-stall", group: "Patterns", title: "Why deals stall", text: "Where in the pipeline do deals stall, and what do the stalled deals have in common? Use their stages, last calls and what was said." },
  { id: "p-wins", group: "Patterns", title: "What the won deals share", text: "What do the closed-won deals have in common compared with the closed-lost ones — stage, source, amount, or what was said on their last calls?" },
  { id: "p-sources", group: "Patterns", title: "Best lead sources", text: "Which lead sources bring deals that move and close, and which bring deals that stall? Say where the numbers are too small to judge." },
  // C-AI-57: what customers keep raising, from the latest call summaries this box holds.
  { id: "p-asks", group: "Patterns", title: "What customers keep raising", text: "Across the latest call summaries, what do customers keep asking for, worrying about or comparing us with? Group the themes and name the deals behind each." },
  // C-AI-56 (Gong's Productivity & Revenue Operations prompts): record clean-up from the fields this box holds.
  { id: "p-hygiene", group: "Clean-up", title: "Records to fix", text: "Which open deals are missing an amount, have no expected close date, or have a close date that already passed? List each with what is missing so it can be fixed." },
  { id: "p-dates", group: "Clean-up", title: "Close dates to move", text: "Which expected close dates look unrealistic given the stage, the last call and the next call booked? Suggest a new date for each and say why." },
  { id: "p-exec", group: "Report", title: "Pipeline summary for leadership", text: "Summarize this pipeline for leadership in three headlines — health, biggest risk, best opportunity — each backed by the deals behind it." },
  { id: "p-biggest", group: "Report", title: "The deals that matter most", text: "Which five deals matter most by amount and readiness, where does each stand, and what is its next step?" },
];

/**
 * C-AI-54 (Gong's prompt library "Account Growth" and "Prospecting" prompts): for the Ask across the Accounts list. Each
 * asks only for what that box holds — per account its open deals and amounts, won and lost counts, how many contacts,
 * the last call and logged reply, 90-day activity, and its open deals' stages and close dates. Nothing here asks what
 * a customer bought or said: the box has no transcripts or products, so a prompt that needed them would invent.
 */
const ACCOUNTS: LibraryPrompt[] = [
  { id: "a-expand", group: "Account growth", title: "Customers with no open deal", text: "Which accounts have won deals but no open deal right now? List them with how many deals they've won and when we last spoke — those are where to look for the next sale." },
  { id: "a-cooling", group: "Account growth", title: "Customers cooling off", text: "Which accounts with won deals have low or no activity in the last 90 days? Rank them by how long since the last call or logged reply." },
  { id: "a-single", group: "Account growth", title: "Open money on one contact", text: "Which accounts with open money have only one contact? Give the open amount on each and why relying on one person is a risk there." },
  { id: "a-concentration", group: "Account growth", title: "Where the open money sits", text: "How much of the open money sits in the top three accounts, and which of those three is least active? Say what to do about it this week." },
  { id: "a-untouched", group: "Prospecting", title: "Accounts not worked yet", text: "Which accounts have no calls yet, or no deal yet? List them and say whether anyone has a deal open there." },
  { id: "a-reopen", group: "Prospecting", title: "Lost accounts worth another look", text: "Which accounts have lost deals and no open deal, but a recent call or logged reply? Say why each one may be worth re-opening." },
  { id: "a-closing", group: "Prospecting", title: "Closing in the next 30 days", text: "Which accounts have an open deal with a close date in the next 30 days, and how active is each of those accounts?" },
];

/**
 * C-AI-15 (Gong AI Builder: "sales content from conversations"): for the Ask over a set of calls (search results, a
 * library folder, a deal's, an account's or a contact's calls; up to 10, or more read in batches). Each turns those
 * calls into enablement material a rep or manager can keep (Save as document) and revise. Every prompt asks only for
 * what was said on these calls, quoted, and says to leave a gap rather than fill it: a guide built from invented
 * replies would teach the team something no customer heard.
 */
const CALLS: LibraryPrompt[] = [
  { id: "s-objections", group: "Build from these calls", title: "Objection-handling guide", text: "From these calls, write an objection-handling guide: each objection customers raised, quoted, how often it came up, and the reply from these calls that moved the conversation forward, quoted with its call. Where no reply worked, say so; don't write one." },
  { id: "s-talk-track", group: "Build from these calls", title: "Talk track from what worked", text: "Write a talk track for the opening and discovery built only from lines on these calls that got the customer talking: the line, quoted with its call, and what the customer said back. Keep it in the order a call runs." },
  { id: "s-questions", group: "Build from these calls", title: "Discovery question bank", text: "List the discovery questions asked on these calls that drew the most useful answers, grouped by topic (need, budget, timing, decision). Quote each question and the gist of the answer, with its call." },
  { id: "s-faq", group: "Build from these calls", title: "Customer FAQ", text: "Write an FAQ from these calls: the questions customers actually asked, quoted, and the answer given on the call, quoted. Mark any question that got no clear answer, so the team can agree one." },
  { id: "s-competitors", group: "Build from these calls", title: "Competitor responses", text: "For every competitor or current solution mentioned on these calls, quote what the customer said about it and how the rep responded, and note which responses the customer accepted. Don't add claims about a competitor that weren't said." },
  { id: "s-best", group: "Build from these calls", title: "What the strongest calls do", text: "Compare these calls: what do the ones where the customer agreed to a next step do that the others don't? Name the behaviours, each with a quoted example and its call." },
  { id: "s-themes", group: "Across these calls", title: "What customers keep raising", text: "Across these calls, what do customers keep asking for, worrying about or comparing us with? Group the themes, count the calls behind each and quote one line for each." },
  { id: "s-open", group: "Across these calls", title: "Promises still open", text: "List every commitment made on these calls, by us or the customer, quoted, with who owns it, any date said and its call. Don't add anything that wasn't said." },
  // C-ACCT-11 (2026-12-26; Gong's AE-to-CSM handover brief, F13.4): the account story for whoever looks after the customer
  // next, from these calls only. Gong's usage and support sections need data EloState doesn't hold, so they aren't asked.
  { id: "s-handover", group: "Across these calls", title: "Handover brief for customer success", text: "Write a handover brief for the person who will look after this customer next, from these calls only: what they are buying and why, in their words; who is involved and their role; what we promised them and what they expect, with any dates said; the concerns or risks still open; and the agreed next steps. Quote each point with its call. Where the calls don't say, write that it is unknown rather than filling it in. If these calls are with more than one customer, write a separate brief for each customer and never mix them." },
];

export const PROMPT_LIBRARY: Record<PromptScope, LibraryPrompt[]> = { call: CALL, pipeline: PIPELINE, accounts: ACCOUNTS, calls: CALLS };

/**
 * C-CI-27 (Gong's quick-start prompts on a call's Ask): three of the call prompts shown as one-click chips while the box
 * is empty — the ones a rep reaches for right after a call. The full library stays behind "Prompt library".
 */
export const CALL_QUICK_START: LibraryPrompt[] = ["c-coach", "c-commitments", "c-followup"].map((id) => CALL.find((p) => p.id === id)!);

/** The library for one box, grouped in order of first appearance. */
export function promptGroups(scope: PromptScope): Array<{ group: string; prompts: LibraryPrompt[] }> {
  const out: Array<{ group: string; prompts: LibraryPrompt[] }> = [];
  for (const p of PROMPT_LIBRARY[scope]) {
    const g = out.find((x) => x.group === p.group);
    if (g) g.prompts.push(p);
    else out.push({ group: p.group, prompts: [p] });
  }
  return out;
}
