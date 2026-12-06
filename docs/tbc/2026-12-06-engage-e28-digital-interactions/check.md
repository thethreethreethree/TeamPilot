# CHECK - Digital interactions: outside tools log emails, messages and meetings on a deal; the account timeline shows them

## Commands

```
npm run db:apply 0438, verify:live 36/36. Rolled-back live probe (counts only, timeouts set): valid accepted; same hash 23505; two null hashes both accepted; bad kind/source/hash 23514; maker from another company P0001; update/delete no-ops (3 rows, 1 email_sent kept); deal's rep reads 3, another company 0; signed-in insert 42501; 'activities' scope accepted. publicApiActivities.test 8/8, accountDetail.activities.test 2/2, RemoteAccount.activities.render 1/1, apiReference drift test passes with the new route. Mutations: dropping .strict() fails 1 test; dropping the company pin fails 1. rls:audit and writer:audit green. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) Deal risk's 'gone quiet' and the deal_gone_quiet agent trigger still look at calls only; an email logged today doesn't stop a deal reading quiet [INFERRED: changing risk semantics is its own decision; follow-up]. (2) The public read API doesn't list activities yet (GET). (3) The pipeline's deal panel doesn't show them; the account page does.

No findings left open at build time.
