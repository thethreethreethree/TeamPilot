# BUILD - A rep added with the team password must set their own on the phone too

### Set-password by Bearer
read-path: POST /api/team/set-password with Authorization -> callerScopedDb -> getUser -> updateUserById(own id) + flag cleared; asserted in set-password route.test.ts (Bearer sets the token's user, cookie never read; a token with no user 401, nothing changed).
write-path: auth password and profiles.must_change_password, the existing service-role writes.
### Phone gate
read-path: (app)/_layout -> PasswordGate -> profiles.must_change_password -> SetOwnPassword -> coachPost -> gate opens; asserted in mobile tests/password-gate.test.ts (rule parity cases incl. a space as the only special; fresh read; fail-open; wired around the Stack).
write-path: through the route above only.
