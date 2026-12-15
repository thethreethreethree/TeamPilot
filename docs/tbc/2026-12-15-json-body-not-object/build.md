# BUILD - A request body of null answers each routes own 400 instead of an unhandled 500

### json-body-not-object
read-path: none
write-path: every route body parse goes through readJsonObject