/**
 * Health-detail redaction (RSS plan Phase 13, 0404; Gong F33.4). Per company, OFF by default; when on, applied with the
 * D15 number rule where every transcript line is stored (transcriptTextForStorage). Rule-based: what it removes and
 * what it can't are stated here and on the setting —
 *   removes: dates (numeric, written, spoken ordinals), ages, ID-like codes and numbers after an ID word, street
 *            addresses and ZIP codes given as such, email addresses (typed or spoken) and links, a profession named
 *            about a person ("I'm a nurse").
 *   can't:   names and medical conditions (they need a language model reading each line); the audio; lines already
 *            stored.
 * Pure. Each rule replaces the matched text with a bracketed label, so a reader sees that something was there.
 */
const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const ORD_WORD = String.raw`(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|twenty[\s-](?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)|thirtieth|thirty[\s-]first)`;
const DAY = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?|${ORD_WORD})`;
const YEAR_WORD = String.raw`(?:and|oh|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)`;
const YEAR = String.raw`(?:\d{4}|nineteen(?:[\s-]${YEAR_WORD}){1,2}|two thousand(?:[\s-]${YEAR_WORD}){0,3})`;
const NUM_WORD = String.raw`(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?|a hundred)`;

/** Professions named about a person. Common ones; a list, so it is plain what is and isn't caught. */
const PROFESSIONS = [
  "nurse practitioner", "registered nurse", "nurse", "doctor", "physician", "surgeon", "dentist", "pharmacist", "therapist", "psychologist", "psychiatrist", "paramedic",
  "teacher", "professor", "lawyer", "attorney", "accountant", "engineer", "electrician", "plumber", "carpenter", "mechanic",
  "firefighter", "police officer", "officer", "soldier", "pilot", "driver", "truck driver", "chef", "cook", "waiter", "waitress",
  "cashier", "clerk", "farmer", "realtor", "real estate agent", "architect", "developer", "programmer", "designer", "consultant",
  "manager", "supervisor", "director", "secretary", "receptionist", "caregiver", "social worker", "veterinarian", "vet",
  "student", "retiree", "banker", "broker", "contractor", "landscaper", "janitor", "custodian", "hairdresser", "barber",
  "pastor", "priest", "minister", "rabbi", "journalist", "writer", "artist", "musician", "photographer", "salesman", "saleswoman",
];
// Words that can stand before a profession ("a retired nurse").
const PROF_ADJ = String.raw`(?:(?:retired|registered|licensed|former|senior|head|lead|certified|part[\s-]time|full[\s-]time)\s+)?`;
const PROF = PROFESSIONS.slice().sort((a, b) => b.length - a.length).map((p) => p.replace(/ /g, String.raw`\s+`)).join("|");

type Rule = { re: RegExp; label: string; keep?: (m: string, ...g: string[]) => string; profession?: boolean };
const RULES: Rule[] = [
  // Email addresses, typed and spoken ("jane dot doe at gmail dot com").
  // Starts only where a run of name characters starts: a bare \b start retried the greedy run from every position inside
  // a long "a-a-a…" run and backtracked it each time — quadratic (measured 2026-12-06: 26k chars 306 ms, 52k 966 ms).
  { re: /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, label: "[email removed]" },
  // Spoken: only at a mail provider, or after the word "email" — "visit us at att dot com" is a website, not a person
  // (review 2026-11-29). A trailing number in the name ("doe 99") goes with it.
  { re: /\b[a-z0-9]+(?:\s+(?:dot|underscore)\s+[a-z0-9]+)*(?:\s+\d+)?\s+at\s+(?:g\s?mail|yahoo|hotmail|outlook|icloud|aol|proton\s?mail|live|msn|comcast)\s+dot\s+(?:com|net|org)\b/gi, label: "[email removed]" },
  { re: /\b(e-?mail(?:\s+address)?(?:\s+is)?\s*:?\s+)[a-z0-9]+(?:\s+(?:dot|underscore)\s+[a-z0-9]+)*(?:\s+\d+)?\s+at\s+[a-z0-9]+(?:\s+dot\s+[a-z0-9]+)*\s+dot\s+[a-z]{2,4}\b/gi, label: "", keep: (_m, lead) => `${lead}[email removed]` },
  // Links.
  { re: /\b(?:https?:\/\/|www\.)[^\s]+/gi, label: "[link removed]" },
  // Dates: numeric (3/4/1985, 1985-03-04), month-day(-year), day-of-month(-year), month-year.
  { re: /\b\d{4}-\d{1,2}-\d{1,2}\b/g, label: "[date removed]" },
  { re: /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, label: "[date removed]" },
  { re: new RegExp(String.raw`\b${MONTH}\.?\s+(?:the\s+)?${DAY}(?:,?\s+${YEAR})?\b`, "gi"), label: "[date removed]" },
  { re: new RegExp(String.raw`\b(?:the\s+)?${DAY}\s+of\s+${MONTH}(?:,?\s+${YEAR})?\b`, "gi"), label: "[date removed]" },
  { re: new RegExp(String.raw`\b${MONTH}\.?\s+(?:of\s+)?\d{4}\b`, "gi"), label: "[date removed]" },
  // Ages.
  // Not a thing's age ("a 2 year old router").
  { re: new RegExp(String.raw`\b${NUM_WORD}[\s-]+(?:years?|yrs?)[\s-]+old\b(?!\s+(?:router|modem|phone|car|house|home|device|plan|contract|account|model|laptop|computer|tv|system|roof|box|line|bill)s?\b)`, "gi"), label: "[age removed]" },
  { re: new RegExp(String.raw`\b(?:aged|age(?:\s+of)?|turning|turned)\s+${NUM_WORD}\b`, "gi"), label: "[age removed]" },
  // Street addresses and ZIP codes given as such.
  // A number, one to three name words, a street word. Not "way"/"place" (ordinary words), and not when the words are
  // ordinary sales talk ("2 lines road ready", review 2026-11-29).
  { re: /\b\d{1,6}\s+(?!(?:lines?|dollars?|months?|years?|days?|weeks?|people|minutes?|hours?|gigs?|plans?|phones?|devices?|a|an|the|per|of|and|or|for|to)\b)(?:[a-z]+\s+){0,2}[a-z]+\s+(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|terrace|circle|highway|hwy|parkway|pkwy)\b\.?/gi, label: "[address removed]" },
  // Apartment/unit/suite only with a number in it ("suite 200", "apt 4B") — not "our suite of products", "unit price".
  { re: /\b(?:apartment|apt|unit|suite)\s*#?\s*(?=[a-z-]*\d)[a-z0-9-]+\b/gi, label: "[address removed]" },
  { re: /\b(?:zip|postal)(?:\s+code)?(?:\s+is)?\s*:?\s*\d{5}(?:-\d{4})?\b/gi, label: "[ZIP removed]" },
  // IDs: a number after an ID word, and letter-digit codes (3+ digits, 6+ characters).
  { re: /\b(?:id|mrn|member|policy|account|record|patient|case|claim|license|licence|passport|ssn|social security)(?:\s+(?:number|no\.?|#|id))?(?:\s+is)?\s*:?\s*#?\s*\d[\d\s-]{2,}\d\b/gi, label: "[ID removed]" },
  // Letter-and-digit codes (4+ digits, 2+ letters, 7+ characters) — not speeds, sizes or times ("300mbps",
  // "10am-12pm", review 2026-11-29). One token at a time (no nested quantifiers on long lines).
  { re: /\b[a-z0-9]{7,24}\b/gi, label: "[ID removed]", keep: (m) => {
    const digits = (m.match(/\d/g) ?? []).length;
    const letters = (m.match(/[a-z]/gi) ?? []).length;
    if (digits < 4 || letters < 2) return m;
    if (/(?:mbps|gbps|kbps|gb|mb|tb|kb|mhz|ghz|am|pm|hz|mg|ml|lbs?|ft|kg|km|mph|k|p)$/i.test(m)) return m;
    return "[ID removed]";
  } },
  // A profession named about a person: the profession goes, the sentence stays.
  { re: new RegExp(String.raw`\b((?:i'?m|i am|i work as|works? as|worked as|she'?s|he'?s|she is|he is|they'?re|they are|my (?:wife|husband|partner|son|daughter|mother|father|mom|dad) is)\s+(?:a|an)\s+)${PROF_ADJ}(?:${PROF})\b(?!\s+of\b)`, "gi"), label: "", keep: (_m, lead) => `${lead}[profession removed]`, profession: true },
];

/**
 * `speaker`: a rep's own line keeps their job ("I'm a manager here") — the profession rule is about the customer
 * (review 2026-11-29). Everything else applies to every line.
 */
export function redactHealthDetails(text: string, opts: { speaker?: string | null } = {}): string {
  if (!text) return text;
  let out = text;
  const rep = opts.speaker === "agent" || opts.speaker === "rep";
  for (const r of RULES) if (!(rep && r.profession)) out = out.replace(r.re, (m: string, ...g: unknown[]) => (r.keep ? r.keep(m, ...(g.filter((x) => typeof x === "string") as string[])) : r.label));
  return out;
}
