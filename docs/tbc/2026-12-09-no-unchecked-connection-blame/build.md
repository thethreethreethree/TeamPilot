# BUILD - Three more phone screens stop blaming the connection without checking it

### No unchecked connection blame
write-path: Home goal save -> setTodayGoal fails -> result.message ?? 'Your goal did not save. ' + reachError(null, online, 'the server').
read-path: session load fails with no cache -> reachError(e, online, 'this call'); door metrics -> message ?? reachFallback('your numbers', failureCause(null, online)); asserted in tests/no-unchecked-connection-blame.test.ts.
