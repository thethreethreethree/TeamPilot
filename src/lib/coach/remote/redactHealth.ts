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
const YEAR = String.raw`(?:\d{4}|nineteen[\s-]\w+(?:[\s-]\w+)?|two thousand(?:[\s-]and)?(?:[\s-]\w+)?)`;
const NUM_WORD = String.raw`(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-](?:one|two|three|four|five|six|seven|eight|nine))?|a hundred)`;

/** Professions named about a person. Common ones; a list, so it is plain what is and isn't caught. */
const PROFESSIONS = [
  "nurse", "doctor", "physician", "surgeon", "dentist", "pharmacist", "therapist", "psychologist", "psychiatrist", "paramedic",
  "teacher", "professor", "lawyer", "attorney", "accountant", "engineer", "electrician", "plumber", "carpenter", "mechanic",
  "firefighter", "police officer", "officer", "soldier", "pilot", "driver", "truck driver", "chef", "cook", "waiter", "waitress",
  "cashier", "clerk", "farmer", "realtor", "real estate agent", "architect", "developer", "programmer", "designer", "consultant",
  "manager", "supervisor", "director", "secretary", "receptionist", "caregiver", "social worker", "veterinarian", "vet",
  "student", "retiree", "banker", "broker", "contractor", "landscaper", "janitor", "custodian", "hairdresser", "barber",
  "pastor", "priest", "minister", "rabbi", "journalist", "writer", "artist", "musician", "photographer", "salesman", "saleswoman",
];
const PROF = PROFESSIONS.slice().sort((a, b) => b.length - a.length).map((p) => p.replace(/ /g, String.raw`\s+`)).join("|");

type Rule = { re: RegExp; label: string; keep?: (m: string, ...g: string[]) => string };
const RULES: Rule[] = [
  // Email addresses, typed and spoken ("jane dot doe at gmail dot com").
  { re: /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, label: "[email removed]" },
  { re: /\b[a-z0-9]+(?:\s+(?:dot|underscore)\s+[a-z0-9]+)*\s+at\s+[a-z0-9]+(?:\s+dot\s+[a-z0-9]+)*\s+dot\s+(?:com|net|org|edu|gov|io|co|us)\b/gi, label: "[email removed]" },
  // Links.
  { re: /\b(?:https?:\/\/|www\.)[^\s]+/gi, label: "[link removed]" },
  // Dates: numeric (3/4/1985, 1985-03-04), month-day(-year), day-of-month(-year), month-year.
  { re: /\b\d{4}-\d{1,2}-\d{1,2}\b/g, label: "[date removed]" },
  { re: /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g, label: "[date removed]" },
  { re: new RegExp(String.raw`\b${MONTH}\.?\s+(?:the\s+)?${DAY}(?:,?\s+${YEAR})?\b`, "gi"), label: "[date removed]" },
  { re: new RegExp(String.raw`\b(?:the\s+)?${DAY}\s+of\s+${MONTH}(?:,?\s+${YEAR})?\b`, "gi"), label: "[date removed]" },
  { re: new RegExp(String.raw`\b${MONTH}\.?\s+(?:of\s+)?\d{4}\b`, "gi"), label: "[date removed]" },
  // Ages.
  { re: new RegExp(String.raw`\b${NUM_WORD}[\s-]+(?:years?|yrs?)[\s-]+old\b`, "gi"), label: "[age removed]" },
  { re: new RegExp(String.raw`\b(?:aged|age(?:\s+of)?|turning|turned)\s+${NUM_WORD}\b`, "gi"), label: "[age removed]" },
  // Street addresses and ZIP codes given as such.
  { re: /\b\d{1,6}\s+(?:[a-z]+\s+){1,3}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|way|place|pl|terrace|circle|highway|hwy|parkway|pkwy)\b\.?/gi, label: "[address removed]" },
  { re: /\b(?:apartment|apt|unit|suite)\s*#?\s*[a-z0-9-]+\b/gi, label: "[address removed]" },
  { re: /\b(?:zip|postal)(?:\s+code)?(?:\s+is)?\s*:?\s*\d{5}(?:-\d{4})?\b/gi, label: "[ZIP removed]" },
  // IDs: a number after an ID word, and letter-digit codes (3+ digits, 6+ characters).
  { re: /\b(?:id|mrn|member|policy|account|record|patient|case|claim|license|licence|passport|ssn|social security)(?:\s+(?:number|no\.?|#|id))?(?:\s+is)?\s*:?\s*#?\s*\d[\d\s-]{3,}\d\b/gi, label: "[ID removed]" },
  { re: /\b(?=(?:[a-z-]*\d){3})(?=[a-z0-9-]*[a-z])[a-z0-9]+(?:-[a-z0-9]+)*\b/gi, label: "[ID removed]", keep: (m) => (m.replace(/-/g, "").length >= 6 ? "[ID removed]" : m) },
  // A profession named about a person: the profession goes, the sentence stays.
  { re: new RegExp(String.raw`\b((?:i'?m|i am|i work as|works? as|worked as|she'?s|he'?s|she is|he is|they'?re|they are|my (?:wife|husband|partner|son|daughter|mother|father|mom|dad) is)\s+(?:a|an)\s+)(?:${PROF})\b`, "gi"), label: "", keep: (_m, lead) => `${lead}[profession removed]` },
];

export function redactHealthDetails(text: string): string {
  if (!text) return text;
  let out = text;
  for (const r of RULES) out = out.replace(r.re, (m: string, ...g: unknown[]) => (r.keep ? r.keep(m, ...(g.filter((x) => typeof x === "string") as string[])) : r.label));
  return out;
}
