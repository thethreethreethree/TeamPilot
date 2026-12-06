# CHECK - Agents can add a deal's contacts to a flow

## Commands

```
agents.addToFlow.test.ts 15/15 (incl. the 1000-row cap); agents route add_to_flow test 5/5; enrolments route 7/7 (opt-out now via the shared function, plus history-without-opt-out allowed). Mutations: enrolling opted-out contacts fails 1 test; dropping the run-time flow check fails 3. npm run db:apply 0432 then verify:live 36/36; read-only probe of rss_valid_agent: add_to_flow true, with role true, bad role false, no flow false, brief true. First npm run check: invariant:audit failed on .limit(2000) in optOut.ts (fixed). npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) The opt-out rule lived only inside the enrol route; a second enrol path would have had to copy it. Now one function (optOut.ts) and both paths call it. (2) canUseFlow mirrors 0377's select policy plus 'live'; the save check uses the caller's RLS and canUseFlow, the run uses canUseFlow — tested both ways on every term. (3) invariant:audit refused my first optOut.ts (.limit(2000) — the server returns at most 1000). A short page there could hide an opt-out and enrol someone who asked not to be contacted; now a full page of 1000 counts as 'failed' and nobody is enrolled (tested at 1000 and 999).

No findings left open at build time.
