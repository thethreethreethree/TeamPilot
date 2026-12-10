# BUILD - A body that is not JSON gets 400 on the tasks, problems, decisions and resolutions routes

### malformed body
read-path: req.json() failure becomes null, then the schema/id check returns 400 before any write (npx vitest run src/app/api/__tests__/malformedBody.test.ts: exit 0, 7 tests; all 7 fail on the HEAD routes).
write-path: no write on a malformed body.
