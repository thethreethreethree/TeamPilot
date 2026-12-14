# BUILD - A company with members always keeps an admin, held in the database, and accepting an invitation is atomic

### last-admin-in-the-database
read-path: profiles, companies, team_invitations
write-path: profiles via the trigger check, team_invitations accept