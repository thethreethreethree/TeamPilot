# BUILD - Adding an existing account from outside the team sends an invitation instead of moving the account

### add-member-invites-not-moves
read-path: auth users by email, profiles, team_invitations
write-path: team_invitations insert, profiles upsert only for this company