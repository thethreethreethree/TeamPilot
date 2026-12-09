# BUILD - Sign-in and chat stop blaming the connection without checking it

### Sign-in and chat wording
write-path: chat pin / close topic throw -> 'the request did not reach the server. Try again.'
read-path: sign-in throw -> signInMessage(e.message, online) -> offline sentence only when online === false; asserted in tests/no-unchecked-connection-blame.test.ts.
