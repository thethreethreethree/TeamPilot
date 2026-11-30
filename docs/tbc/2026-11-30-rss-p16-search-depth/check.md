# CHECK - Search depth: more filters, scorecard filter, tracker window and stages

## Commands

```
npm run db:apply -- 0420 → applied; re-run once after the coalesce fix (re-runnable), verified live
probe (rolled back): last 25% at a stage saves; two windows, a share without first/last, 99%, 20 s refused; the window can't change; the live view carries the columns
npx vitest run search (every new filter), trackerWindow (window rule, stages, scope, batched stage reader), trackerScan, smartTrackerScan, trackers routes, KeywordTrackers → passed
npm run check → gates the commit
```

## Findings

1. 0420's share check passed a percent with no first/last (a CHECK passes on NULL — the 0412 lesson again). Found by the probe; coalesced and re-applied.
2. Both tracker scanners read the transcript unpaged — a long call lost its end, exactly where a 'last part' window looks. Paged.
3. The first batched stage reader used .limit(5000), which PostgREST caps at 1000. Paged by id.

No findings left open at build time.
