# BUILD - Phase 22b: saved documents — keep an Ask answer, revise it from the same calls (F13.11)

### Saved documents
write-path: AskCalls 'Save as document' -> POST /api/coach/remote/documents -> saveDocument (calls opened as caller, hidden check) -> coach_documents + version 1; Revise -> POST documents/{id}/revise -> reviseDocument -> askCoach/askCoachDeep -> next version.
read-path: GET /api/coach/remote/documents -> listDocuments (owner, hidden withheld, versions) -> Documents page.
