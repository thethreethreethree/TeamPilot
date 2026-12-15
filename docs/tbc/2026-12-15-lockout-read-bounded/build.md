# BUILD - The sign-in lockout reads the newest attempts of one window and logs a failed read

### lockout-read-bounded
read-path: login_attempts newest first, one window, at most 500
write-path: none