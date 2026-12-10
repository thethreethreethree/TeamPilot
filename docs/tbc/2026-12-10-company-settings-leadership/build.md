# BUILD - Only leadership changes company settings; members see them read-only

### settings leadership gate
read-path: GET reads getCurrentAuthContext and returns canEdit = isAdmin; the page reads settings.canEdit (npx vitest run src/app/api/settings: exit 0, 9 tests; the 403 test fails on the HEAD route).
write-path: PATCH writes companies only when isAdmin; else 403 before update.
