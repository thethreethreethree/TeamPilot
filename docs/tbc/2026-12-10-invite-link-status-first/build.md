# BUILD - An invite link is checked before anyone signs up

### invite status
read-path: GET reads team_invitations by code with the service role; the page reads the status before the session check (npx vitest run src/lib/team/__tests__/inviteStatus.test.ts src/app/api/team src/app/invite: exit 0; route and page tests fail on the HEAD files).
write-path: none.
