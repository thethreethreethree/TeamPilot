# BUILD - Pushes never reach a removed member

### push skips removed
read-path: profiles (status removed) for the recipient ids, then subscriptions for the rest (npx vitest run src/lib/notifications: exit 0, 29 tests; the 3 new fail on the HEAD sender).
write-path: none.
