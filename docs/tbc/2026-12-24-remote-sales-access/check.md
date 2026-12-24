# CHECK - A Remote Sales only code locks a company to Remote Sales and lands it there

## Commands

```
npm run sql:harness on local Postgres 16 with 0586 present
  ✓ 0586: a remote_sales code creates a company locked to Remote Sales, owned by the redeemer
  ✓ 116 claim(s) checked against real Postgres.
the same with 0586 moved aside
  ✗ 0586: a remote_sales code creates a company locked to Remote Sales, owned by the redeemer
      new row for relation "pilot_codes" violates check constraint "pilot_codes_module_check"
npm run check → gates the commit
```

## Findings

[OBSERVED] production runs redeem_pilot_code without the profile row lock and without the care plan check that 0199 added, because 0207 recreated it from 0197; 0586 restores both and the harness claim asserts them

[OBSERVED] a module-locked Sales Coach or C.A.R.E account had no sign-out once its shell covered the hub sidebar; the shared SignOutButton now sits in those shells for a locked account


[OBSERVED] a Sales Coach only account opening Remote Sales still had the hub sidebar beside it, and every link in it bounced the account back to Sales Coach; the Remote Sales layout now covers the window for that lock too and the shell carries a link back to Sales Coach, with a render test for both cases

[OBSERVED] the Sales Coach parts reused inside Remote Sales link to Sales Coach pages (a call After-Pitch, the dispute queue, the progress arena), which a Remote Sales only account was bounced from to the module home; the lock redirect now sends those to the call page, Coaching and Profile, with tests for each and for the other locks

## Cross-examination findings and what was done

[OBSERVED] C1 an in-person session opened by a Remote Sales only account moved itself to Sales Coach and the lock sent it straight back, round and round; the shell now provides a confined flag and the session page says the call is not part of Remote Sales instead of moving

[OBSERVED] C2 the lock redirect dropped the query, so a cited moment lost its timestamp; the call redirect keeps it and the home fallback does not

[OBSERVED] C3 the After-Pitch, dispute and arena links were bounced home; mapped to the call page, Coaching and Profile (the pattern interrupt page has no Remote Sales twin and still goes home)

[OBSERVED] C4 and C5 a role that could not be read answered as leading, which now moves a rep onto the manager board, and a missing user never answered, which left the tab bar empty; the hook answers unknown and both callers treat it like a rep

[OBSERVED] C6 the door figures on the Remote Sales board read a confident zero; they now read a dash with the words not counted for phone and video calls, still collapsed and not deleted

[OBSERVED] C7 the code generator script refused remote_sales; it accepts it

[OBSERVED] C8 a Remote Sales only account could not reach its password, two factor sign in, quota target or score visibility; Remote Sales now has a Settings page with those panels

[OBSERVED] C9 a team lead on the reporting tree saw whole company totals on the board that is now a manager first page; the reader takes the lead rep list and the route passes it when the tree narrows the roster

[OBSERVED] S3 the add person dialog said Sales Coach on the Remote Sales People page; it names the product

Closed on the record: S1 the board leaves out calls the visibility setting hides from managers and says so, while a rep own Profile counts them, which is the setting working; S2 the hub sidebar behind a full screen shell stays in the tab order, the same as the Sales Coach and C.A.R.E shells today, kept as a follow up; S4 a care lock reaching the Remote Sales layout only happens if the middleware fails open; S5 the review hooks were observed firing in this session after the edit, the push was refused until both reviewers finished

## Supervisor findings and what was done

[OBSERVED] the supervisor answered NOT READY on two broken paths: a confined rep was told a callback was in Tasks, a page outside the module, and the meeting review link and the command palette led out of it too; and on a phone the top bar menu button opened the hub sidebar under the covering shell, so it did nothing. Tasks and the meeting review link are not offered to a confined account, the command palette is not mounted for a locked account, and under a locked Remote Sales shell the top bar shows Back and the theme switch instead of the menu button

[OBSERVED] improvements taken: Remote Sales Settings carries the product and methodology editors (moved out of Sales Coach Settings unchanged) and the theme panel; Team is laid out as the door to door manager page with the rubric, the unscored backlog and the dispute queue above the board; Adjust score and the progress links open the Remote Sales pages for a phone or video call; the founder code page lists Remote Sales; the hub sidebar is inert behind every covering shell

Kept as decided: managers open on Team in both modes and Start a call is open on Calls, because the owner asked for a manager page and the board that sat above Start a call moved to Team

## Second review round and what was done

[OBSERVED] the supervisor answered NOT READY again: a company made from a Remote Sales code starts on UTC and the only pages that set its time zone sit behind the lock, so Today, follow up due dates and call briefs used a UTC day; Remote Sales Settings now has a Company panel (name and time zone, through the same settings route, read only when that route says the save would be refused, with a button for this device time zone), plus the name and notification mute panels from the hub settings

[OBSERVED] improvements taken: the phone header wraps instead of squeezing the title to nothing; switching mode on Team, People or Settings stays on that page; the redeem error for an existing account links to sign in and back instead of pointing at a link the page does not have; a link to one dispute scrolls to it once the queue has loaded

[OBSERVED] cross examination round two: the admin only notice read who usesSales Coach (a missing space, also on the Sales Coach page) and now has the space; a locked Remote Sales shell hid the Learning Mode button and now carries its own, as the Sales Coach and C.A.R.E shells do; a sidebar button that mounts after the shell stayed in the Tab order and is now caught when it mounts; demo mode left the Remote Sales address blank waiting on a role and now answers unknown; the push gate missed git with a global option before push and bash -c pushes and now catches both, checked with thirteen cases; the review ledger path is anchored to the repo; the in person call notice and the layout lock decisions have tests

Closed on the record: a push the remote refuses still uses up the review pair, which only asks for another review before the retry; the hub sidebar may show for a moment on a slow full page load, the same as the Sales Coach and C.A.R.E shells; the lock covers the dashboard pages and not the mobile C.A.R.E page, which predates this build and whose data the row rules still guard

## Third review round and what was done

[OBSERVED] cross examination round three found the push gate still let a push through when a commit message held an apostrophe and a later single quote followed, missed pushes wrapped in env, sudo, command, time or nohup, git -P and space separated git options, and blocked commit messages and heredocs that only mentioned bash -c git push; the detector is now a small reader in its own file that takes quotes in one pass, reads sh -c and eval scripts as commands, and finds git and its subcommand past any wrapper, with 48 cases in both directions in the test suite

[OBSERVED] a hand edited dispute link with a bad escape threw inside the queue and would have taken the Coaching page down; it now just does not scroll, with a test

[OBSERVED] the company panel sent the name with every save, so a stored name the form refuses blocked a time zone fix; it sends only what changed

[OBSERVED] the dashboard Learning Mode button stayed in the Tab order under every covering shell; it is tagged as hub frame and goes inert with the sidebar

[OBSERVED] the notice spacing fix had no test; one now renders the notice for both products and fails when the space is removed, checked by removing it

[OBSERVED] the third round supervisor answered READY, after a demo mode dev server run from a copy of the app (the header wraps at 375 pixels with no sideways scroll, switching mode on Team and Settings stays put, an unknown role opens Profile) and mock ups at 360 and 375 pixels; its improvements taken: the push reader joins a backslash line continuation, drops a trailing comment and counts git only where it is the command run, so echo git push is not a push (55 cases); the bell link for a phone or video dispute now carries the dispute anchor; the redeem sign in link carries the key already typed

Closed on the record: a push recorded before it runs, so a refused push or a dry run asks for a new review pair, which only costs time; on a 360 pixel phone a manager in a Sales Coach only account sees Sign out on a third header row, with nothing cut off; the hook commands in the settings file use paths relative to the project folder, as the existing graphic inspection hooks do; anchoring them to the project directory variable means editing that file, which takes effect only after a restart and is left for the next session start rather than rewritten mid session

## After the push: the owner time zone at redemption

[OBSERVED] a company made from a code starts on UTC, so until its owner found Settings the Today page, follow up due dates and call briefs used a UTC day; the redeem page now sends the owner device time zone and the redeem route saves a valid one on the new company through the owner own client, ignoring an unknown zone or UTC, and a failed save leaves UTC without failing a redemption that already used the code; the SQL harness claim for 0586 now proves the new admin may set the time zone under the row rules (it first failed for want of the default table grants the other row rule claims set, which it now sets), and route tests cover the save, the ignored values and both failure kinds

[OBSERVED] the supervisor answered READY after running all four code kinds through real Postgres in the route order (each owner set a time zone, the module lock and the guidance columns stayed as they were, a plain member was refused and an owner who also tried to clear the lock was refused); both reviewers found that the shared zone check took offsets such as plus five thirty, which Postgres reads with the sign flipped, and forms Postgres rejects; it now takes named zones only, the schedule settings route uses the same check instead of its own copy, and none of the 27 production companies held another form (read only probe); a save the row rules filter out is now logged, a redemption with no company saves nothing, the done screen names the zone it set, and the helper is named browserTimeZone so it is not mistaken for the door to door one that falls back to UTC

Closed on the record: the finance today function has no UTC fallback for a zone Postgres rejects, which could stop report delivery for every company; no stored zone can do that today and the named zone check keeps new ones out, so the fallback is left as a follow up rather than a migration in this change

## After the push: the owner time zone at onboarding

[OBSERVED] a company made through the setup wizard rather than a code also started on UTC; once the setup function commits and the owner is its admin, the wizard now sends the browser zone to the settings route, which checks it is a named zone and that the caller is an admin; UTC or no zone sends nothing, and a refused or dropped save is logged and still opens the dashboard, since Settings shows the zone; tests cover the save, both skipped cases, both failure kinds and a failed setup sending nothing, and the save test fails when the save is switched off

[OBSERVED] the cross-examiner found nothing blocking: a body holding only the zone is accepted, the new owner is an admin the moment the setup function commits and the row rules let that admin change the zone; it found the refused and dropped test would pass with the save removed, nothing proved the save finishes before the redirect, and the test fixture kept the last test setup function result; the refused and dropped test now checks the save was sent, a new test holds the save open and checks the page has not left until it finishes (it fails when the save is not awaited), and the fixture is reset before each test

[OBSERVED] the supervisor answered READY after running the setup function and the zone update as the signed in user in local Postgres (the new owner is an admin and the update lands, with every companies trigger in place); it found that the setup function returns an existing company instead of refusing, so a wizard tab finished after setup by an admin would replace a zone chosen in Settings, and that the save had no time limit; the wizard now reads the company zone first and saves only while it is still UTC, and both requests give up after 8 seconds; tests cover a chosen zone left alone, a failed read, and the time limit, and dropping the UTC check fails two of them

Closed on the record: the wizard does not say on screen which zone it set, because it goes straight to the dashboard and Settings shows the zone; a database level claim for the owner the setup function makes is added with the next change, which adds the trigger it would meet

## After the push: the database refuses a time zone it cannot use

[OBSERVED] the app checks a company time zone before saving it, but the database only required text, and the companies row rule lets an admin write the column directly; a zone Postgres rejects would make the finance today function raise for that company (it is plain SQL so views can inline it, so it cannot catch the error), and an offset is read with its sign flipped; migration 0587 adds a trigger that refuses, on insert and on a changed zone, anything that is not a named zone in the Postgres zone list, for every writer; the three app writers already check first, so the only way to meet the refusal through the app is a zone the browser knows and Postgres does not, which both settings routes now answer with a 400 sentence instead of a generic 500 (the redeem route already logs it and keeps UTC); the SQL harness claim checks named zones pass, five bad forms and an unknown insert are refused, an unrelated edit does not re-judge a stored zone, and the owner the setup function makes can set a named zone as the signed in user and is refused an offset; it fails when the migration is removed; the live invariant list now requires the trigger

## After the push: the database refuses a time zone it cannot use

[OBSERVED] the app checks a company time zone before saving it, but the database only required text, and the companies row rule lets an admin write the column directly; a zone Postgres rejects would make the finance today function raise for that company (it is plain SQL so views can inline it, so it cannot catch the error), and an offset is read with its sign flipped; migration 0587 adds a trigger that, on insert and on a changed zone, accepts only a named zone in the Postgres zone list and stores the list own spelling, for every writer; the three app writers check first, so the only way to meet the refusal through the app is a zone the browser knows and Postgres does not, which both settings routes now answer with a 400 sentence instead of a generic 500 (the redeem route logs it, keeps UTC and reports the zone as stored); the live invariant list now requires the trigger

[OBSERVED] the cross-examiner found nothing blocking and no other companies trigger raising 22023; it asked that the refusal check need the trigger message as well as its code, so another 22023 stays a 500, that the harness claim check the code, and that it rewrite a stored zone unchanged as the schedule route does; all three are done, and the claim fails when the trigger early return is removed

[OBSERVED] the supervisor answered NOT READY: the first trigger matched the zone list exactly, so a zone typed in the wrong case in Settings, which Postgres would have used, was refused with a sentence saying the server does not know it, and spelling it properly in the app did not reach aliases; the trigger now looks the zone up ignoring case and stores the list own spelling (no two zone names differ only by case, locally or among production 1,195), so the app no longer respells anything; it also refuses the posix and right copies and Factory, which Postgres lists and the app cannot read; the harness claim covers lowercase and uppercase zones stored in proper spelling, those refusals, and the owner the setup wizard makes; the supervisor looked again and answered READY after storing wrong case zones through the trigger as a signed in admin and checking every production zone name; it read production read only: 27 companies, each matching a zone name exactly, so nothing stored is refused or respelled

## After the push: the setup wizard says which zone it will set

[OBSERVED] the last step of the setup wizard now says the company time zone will be set from this browser unless it already has one, and that Settings can change it, because launch goes straight to the dashboard; the step only renders after clicks, so reading the browser there cannot mismatch hydration (the supervisor saw it in headless Chrome at 1280 and 390 wide, with no hydration warning); tests check the line names the zone and that it is absent on UTC while the page is on the last step

Closed on the record: the remove button on an invite row overflows the card at 390 wide, which predates this change

## After the push: finance defaults take the company day

[OBSERVED] a sweep for the same time zone class found two finance routes still choosing a day from UTC after 0583 moved the ledger to the company day: the inventory page offered the open period holding the UTC day while the inventory posting functions date the entry by the company day, so a company ahead of UTC with monthly periods was offered last month for the first hours of the 1st and the containment check refused the posting; and an expense policy created with no date started on the UTC day, so a cap set early in a day ahead of UTC also caught the previous day of claims; both now ask the database for the company day through one helper, which logs a failed read and falls back to the UTC day as before; tests cover the period filter, the default start day, a given date kept, and the fallback; the other UTC date uses in Remote Sales were read and are day arithmetic or already take the company day

[OBSERVED] the cross-examiner found nothing blocking: the database answers the date as a day string whatever the date style, the function runs under the caller row rules so another company id gives the UTC day and nothing else, and the tests fail against the old code; the date tests now run on a fixed clock so they cannot cross midnight, and a test covers a caller with no company

Closed on the record: the finance pages fill their default transaction dates from the browser day rather than the company day, a follow up; the inventory read now makes a profile read before its other reads, a small extra wait; the supervisor answered READY after posting all three inventory movements in the company day period as a finance user of a company ahead of UTC (the old UTC pick was refused by the containment check), and found two older faults on the same screen, taken up next

No findings left open at build time.

## After the push: the first inventory item works, and Settings shows the stored zone

[OBSERVED] the finance supervisor found two older faults on the inventory screen: adding an item sent no company, so the row rule refused it and the screen read as no permission; and the inventory accounts were only made by the first post function call, so a new company first Receive met a raw database error before any account existed; the item add now sends the signed in company (400 when there is none), and migration 0588 makes the inventory accounts when the first item of a company is inserted, by a trigger function that runs as the definer and that no signed in user can call; a production read showed no inventory items and one finance company, so there is nothing to backfill; the SQL harness claim refuses an item with no company, adds one as a CEO, receives five at two, and finds each inventory account exactly once

[OBSERVED] the cross-examiner found nothing blocking: the migration applies twice cleanly, the trigger is what makes the first receipt post (with it dropped the receipt fails), an item for another company is refused by the row rule and seeds nothing there, and clients cannot call the helper; it found that cost of goods would now flow into a 5000 the company chart creates as cost type none, which break even counts as a fixed cost, so when the trigger is the one making the inventory accounts a 5000 still on none becomes direct, as 0180 intends, and a later deliberate change is left alone; the migration also brings any company that already has items up to the same state, so it does not depend on the production read; the harness claim now checks the cost type, the other company refusal and a later item leaving a reclassified 5000 alone; the settings test now checks the save asks for the zone back, and the inventory route has a no company test

[OBSERVED] the 0587 supervisor asked that Settings show the zone the database stored, since 0587 keeps the zone list own spelling; the settings save now returns the stored zone and the company panel shows it, so a zone typed in lower case reads back properly and Save goes quiet; a reply without a zone keeps the zone as typed; the panel test fails when the panel ignores the reply

## After the push: one click finance actions take the company day

[OBSERVED] four one click actions on the finance pages sent the browser day as their date: paying a bill, recording a receipt, converting a purchase order to a bill, and registering an asset; for a user away from the company zone that is not the ledger day, so a payment late in their evening could land in the next period, or be refused by it; the pages now send no date, and each route asks the database for the company day through the same helper the inventory and expense policy routes use, with a date that is sent still used as given (other callers and the typed date fields are unchanged); with no date and no company nothing is posted; tests cover the company day used for all four, a sent date kept with no company day read, and the no company refusal; the asset test fails when the route falls back to the UTC day

[OBSERVED] the supervisor answered NOT READY: the change works (first item, first receipt, the stored zone shown, against real Postgres as the signed in role, with concurrent first items and the mfa rule), but the same missing company fault sits in two more finance inserts: adding an exchange rate, and staging opening balances (the batch and its lines); none of those columns has a default, so every finance role was refused and told it may lack permission; both routes now send the caller company, with tests; a sweep of every finance insert under src found no other row built without it; the panel now gives the time zone note only when the zone changed

[OBSERVED] the class sweep went past finance: 237 tables need a company with no default and no before insert trigger (read from the migrated harness database), and of the app inserts into them, 32 do not name the company in the call itself; each of those builds its rows with the company where the rows are made (read one by one), so these four finance inserts were the only ones without it

[OBSERVED] the cross-examiner of the company day change found nothing blocking: the only callers of the four routes are the four pages, the company read is the one each posting function itself requires, and the core tests fail against the old code; it found the Controls page still sent the browser day for four dates the user never types (an expense policy start, a mileage rate, a per diem rate, an exchange rate), which also kept the expense policy route default from ever being reached; the page now sends none, and the rates route starts a rate with no date on the company day, with tests; a stale comment on the assets page is removed

## After the push: the inventory page reads its period again

[OBSERVED] the inventory page reads the open period holding today when it loads, so a tab left open past midnight kept offering yesterday period and the ledger refused the posting; the page now reads it again when the tab comes back and after a refused posting; a render test covers both, and each fails when its reload is removed

[OBSERVED] the supervisor looked again and answered READY: the rate and opening balance inserts now work for a finance role, the whole app sweep (266 tables) found no other insert without the company, and the cost type logic held under two first items at once, a deliberate reclassification and the backfill applied twice; it asked two things: that the first item not reclassify a 5000 that already carries postings, because bills, expenses and journal entries may post to it and its past break even figures would move, so 0588 now changes 5000 only while it has no journal lines (the harness claim adds a company with a posted 5000 that stays as it was); and that a company which made a period without setting up finance not meet the raw journal sentence on Receive, so every finance refusal now drops the table name the ledger triggers put first, and the missing account sentence says to set up the ledger first, with tests

[OBSERVED] the supervisor of the company day change answered READY after posting all four actions as a signed in finance user for a company in Hong Kong and one in Pago Pago, with periods split at the company today: each landed in the period the ledger expects, where the old browser day landed in the neighbouring one

Closed on the record: date fields the user can see and change (schedule payment, payroll pay date, opening balance date, delegation start) still start on the browser day, and the month boundary refusal names the company day without saying so; both are follow ups

[OBSERVED] the cross-examiner looked at the follow ups and found nothing blocking (ten new tests fail against the old code; every finance insert under the finance routes now names the company); it found that a failed refresh on the inventory page, which can now happen on any return to the tab, replaced the whole page with the failure screen and lost what the person had typed; a refresh after the first load now keeps the page and the last good data and says in the banner that it shows what was last loaded, with a test that the typed quantity survives; a test now checks that a zone change carries the time zone note

[OBSERVED] the supervisor looked at the two follow ups, found both right (every table prefixed sentence still names its subject without the prefix, no route or test depended on the old text, and no finance error path skips the classifier) and answered NOT READY on one more case of the same fault: payroll, depreciation and asset disposal post to accounts (1900, 6500, 7100, 6100, 2300, 2400, 2500) that 0166 and 0167 gave only to companies that already had a chart that day, so a company that sets up finance today was refused with an account missing sentence and had no screen to add them; a read only production probe found the one finance company has them all and no payroll runs or assets; migration 0589 makes finance set up add those accounts and gives them to every company with a chart, skipping codes it has; the harness claim sets up a company with fin_init_company as a signed in CEO, then posts a payroll run and depreciation, and fails without the migration

[OBSERVED] the supervisor looked again and answered READY: the set up function matches 0583 apart from the added accounts, its grants are unchanged, no check constraint is on the subtype, and on a company set up with fin_init_company as a CFO it posted depreciation, a disposal and a payroll run with employer tax, and the journal balanced (4,380 each side); the backfill added only missing codes and kept a company own 6500 name

No findings left open at build time.


## After the push: finance date fields start on the company day

[OBSERVED] the supervisor of the company day change found date fields a person can see and change still starting on the browser day: the schedule payment date beside Pay on the bills page, the payroll pay date, the opening balance date, the report schedule first send, and the delegation start on Controls, where the live delegation badge also compared against the browser day; a new GET /api/finance/today answers the company day through the same helper, and a hook starts each field on the browser day and moves it to the company day when the answer comes, unless the person has already changed it; every field on a page shares one request; the delegation badge judges on the company day as the database does (0583); a failed read keeps the browser day; tests cover the route (signed out, no company), the move, a typed day kept, a failed or malformed answer, and the shared request; the comma expression in the remote agents runs read (src/app/api/coach/remote/agents/route.ts) is written as a loop, which clears the one lint warning

## Cross-examination of the company day fields

[OBSERVED] the cross-examiner found nothing blocking and two things worth fixing, both fixed: a failed database read made /api/finance/today answer 200 with the UTC day, which then replaced a correct browser day for a user in the company zone, so the route now answers 503 through a new readCompanyFinanceDay (no fallback) and the page keeps the browser day; the shared company day survived a sign-out and sign-in on the same tab, so clearPersonalBrowserData now clears it; the cache lasts one minute instead of five, so a page opened just after the company midnight does not start on yesterday for long; the stale comments on Controls and Opening balances are corrected; new tests cover the 503 (error and empty answer), a failed read not being kept (it failed with the clear removed), a cleared cache asking again, and sign-out clearing it

[OBSERVED] the supervisor answered READY on the final tree and named two follow-ups, both taken into the next change: the Controls live delegation badge now asks for the company day once and so stays on the old day for a page left open past the company midnight, and the Statements period buttons, the contractors default tax year (page and route), the tax year range and the budget year still start from the browser or UTC clock; only the Statements buttons and the contractors route are changed next, and the tax range and budget year stay as they are because both are visible, editable fields that differ only for hours at a year boundary

## After the push: the period buttons, the tax year and an open Controls page follow the company day

[OBSERVED] taken from the supervisor follow-ups: the Statements This month, This quarter and This year buttons build their range from the company day (useCompanyToday) instead of the browser clock; the contractors 1099 worksheet opens on last year while it is January for the company, read through companyFinanceToday when no year is sent, instead of the UTC month; useCompanyToday asks again when the tab comes back into view and every ten minutes, so a Controls page left open past the company midnight stops showing yesterday's delegations as live; tests cover January, February and December 31 for the company and a sent year (two fail on the old route), the company month and quarter and the browser month on a failed read (all three fail on the old page), and the tab return and the timer (both fail with the re-ask removed)

[OBSERVED] the cross-examiner found nothing blocking; applied: a failed profile read while choosing the default tax year now falls back to the UTC day instead of refusing the worksheet, and the ten-minute check waits while the tab is hidden; new tests cover no company and a failed company read, This year, the exact browser month on a failed read, a hidden tab not asking, and no asking after unmount (each failed with the matching code removed); the Statements refetch when the company month turns while This month is selected was judged right, since the range label shows the new month

[OBSERVED] the supervisor answered READY after driving Statements, Contractors and Controls in a local browser with a Tokyo clock on January 1 against a company still on December 31 (answers faked, no production data): the buttons read the company month, quarter and year, a hidden tab asked nothing, an unmounted page stopped asking, the contractors box synced to the server year, and the Controls badge moved past the company midnight without a reload; next change, from its notes: a Statements report on This month swaps to the new month on its own at the company midnight, so the range will be fixed when the button is pressed; the inventory route company read gets the same catch as contractors; the contractors year box drawn from the browser clock on the server render gives a hydration mismatch at a year boundary

## After the push: the supervisor notes, the inventory message and the wizard invites

[OBSERVED] a Statements period button now fixes its range on the day it was pressed, so a report open on This month stays on that month past the company midnight until a button is pressed again; the inventory route company read falls back to the UTC day on a failed profile read, as contractors does, and the route returns the day it chose the open period for, which the page now names when no period holds it (No open period holds 2031-01-01) instead of saying today; the contractors year box and heading start empty (the tax year) until the server answers, so the first draw matches the server render; the setup wizard no longer lists an invite answered 409 (already pending or already a member) as failed, which a wizard tab finished after setup produced for every invite it re-sent; tests cover each and each failed with its fix removed

[OBSERVED] the cross-examiner found nothing blocking and proved one regression, fixed: a Statements period pressed before the company day had answered was fixed on the browser day, so on a cold load in another zone This month could stay on the wrong month; useCompanyTodayAnswer now says whether the day is the server answer, and a press before it waits and fixes the range on the answered day (the test fails with the old fix-on-press); also applied: the wizard sends one invite per email (a repeated email came back 409 and, now that a 409 is not listed, would vanish without a word), and a test shows a 400 or 403 is still listed as failed; left as they are: the inventory toast wording on the rare UTC fallback, and This month staying highlighted past midnight since the heading prints the dates

[OBSERVED] the supervisor answered READY after driving the pages in a local browser (Tokyo clock on January 1, company still on December 31, answers faked): it reproduced the early press locking on the browser day in the first version and saw the update give the company month and hold it past midnight; the contractors server render showed an empty box and the tax year with no hydration warning; the inventory message named the company day and posted nothing; next change, from its notes: the inventory route returns a day only when it is the company day, so a failed read keeps the general wording, and the contractors failure banner says its sentence once

## After the push: inventory names only the company day, and the contractors banner says it once

[OBSERVED] from the supervisor notes: the inventory route still chooses the open period for the UTC day when the company read or the company day read fails, but now returns a day only when it is the company day (readCompanyFinanceDay), so the page keeps its general wording instead of calling the UTC day the company day; the contractors failure banner read Could not load the 1099 worksheet: Could not load the 1099 worksheet.. and now says the sentence once, keeping a different reason after it (Invalid year.); tests cover a failed company read, a failed and an empty day read, and both banner cases, and each failed with its fix removed

[OBSERVED] the cross-examiner found nothing blocking (only two readers of the inventory answer, both fine with a null day; every error string the contractors page can receive gives one clean sentence); applied: the route comment now says the day is null when it could not be read, the banner pattern keeps whole words and drops a separator, and a test covers the page own fallback (an answer with no error text), the one mutant that survived; left on the record: on the rare failed company day read the open period offered is still the UTC day one, as before this change, and a mismatched posting is refused loudly by the period check

[OBSERVED] build-supervisor verdict on this batch: READY, nothing broken; the two new inventory tests and the contractors banner tests fail on the last committed code; only the inventory and AR pages read this route and AR reads only items; not seen in a real browser this round (the local dev page kept reloading while other files changed); taken forward: eleven other finance banners repeat their sentence the same way, to move onto one shared helper, and the contractors page shows undefined in the year box in demo mode
