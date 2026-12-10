# BUILD - The AI connection test needs a signed-in member

### llm/ping sign-in
read-path: getCurrentAuthContext reads the caller's profile; null means 401 before chooseProvider (npx vitest run src/app/api/llm/ping: exit 0, 2 tests; on the HEAD route the 401 test fails).
write-path: none.
