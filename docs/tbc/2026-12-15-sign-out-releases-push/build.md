# BUILD - Signing out stops this browser receiving the account notifications

### sign-out-releases-push
read-path: the browser reads its own push subscription at sign-out
write-path: delete of this endpoint row, then the caller row is saved