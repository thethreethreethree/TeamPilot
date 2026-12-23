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

No findings left open at build time.
