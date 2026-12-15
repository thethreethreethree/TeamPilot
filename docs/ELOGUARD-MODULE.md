# Eloguard module (2026-12-15)

Eloguard is the anti-phishing Chrome extension (Manifest V3, v0.3.0, extension ID `pmkppiinkpicmkogmoconkhoilcgmmgb`),
built and tested in its own repository and copied here unchanged into `extension-eloguard/` (without `.DS_Store`).
The signing key folder of that repository is never copied.

## Where it lives

| Surface | Route | Who sees it |
|---|---|---|
| Public page | `/eloguard` | Anyone. Listed in the sitemap and the landing footer. No download. |
| Module page | `/dashboard/eloguard` | Any signed-in user (sidebar entry "Eloguard"). Shows the install steps. |
| Download | `GET /api/eloguard/download` | Signed in **and** the company is allowed (below). The route zips `extension-eloguard/` on request. |
| Access check | `HEAD /api/eloguard/download` | Same check, no file. The module page uses it to say up front whether the download is available. |

## Why the download is not public

This build is made for one client: its files name that client and its accounts. So:

- it is never a file under `public/`: it is zipped behind sign-in;
- the public page and its pictures never name the client (`src/app/eloguard/__tests__/page.test.ts` enforces this);
- other signed-in companies cannot download it.

A public, generic build would need a separate build from the Eloguard repository. That is a founder decision.

## Setup step (blocking, outside the repo — CLAUDE.md §1.5.3)

Who may download is set by **`ELOGUARD_COMPANY_IDS`** in the Vercel production environment: a comma-separated list
of company ids. ELOSTATE's own company is always allowed.

- **The client this build was made for** is allowed in code: `ELOGUARD_CLIENT_COMPANY_IDS` in
  `src/lib/eloguard/access.ts` (added 2026-12-15, when the hosting dashboard could not be reached from the build machine).
  Its staff can download and connect with nothing set in Vercel.
- **Unset env:** ELOSTATE staff and the client above can download.
- **To let another company's staff download:** add its company id to `ELOGUARD_COMPANY_IDS` and redeploy, or to the
  code list above and push.

To check it: sign in as a user of the listed company and open `/dashboard/eloguard`. The **Download Eloguard**
button shows; a company that isn't listed sees "Eloguard is set up for each company…" instead.

## Updating the extension

Copy the new build into `extension-eloguard/` (again without `.DS_Store` and without the key folder), then run
`npx vitest run src/app/api/eloguard src/lib/eloguard`. The second path holds the contract test
(`extensionContract.test.ts`): the new build's platforms, signal names and text cap must still fit the assess route. The page version comes from `extension-eloguard/manifest.json`.

## AI second opinion: provider (decided 2026-12-15)

From 0.3.0 the extension sends a message its on-computer checks are unsure about to `POST /api/eloguard/assess`, with
emails, card numbers and phone numbers taken out first; the server keeps no text. The server answers through `llmCall`,
which in production uses **DeepSeek** (the only provider switched on; `/api/health` shows `anthropic: false`).

The founder chose to **keep DeepSeek** for this (2026-12-15), over adding a paid Anthropic key for Eloguard alone or
switching the second opinion off. Whether guests need to be told is for whoever advises on privacy; no wording is
drafted here. To revisit: route `engine: "eloguard_assess"` to another provider, or make the route answer 503.
