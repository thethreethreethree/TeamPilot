# BUILD - A contact taken off a call is no longer readable through it; 'Not them' is remembered

### Current call link
write-path: CallContacts Not them -> POST /:id/contacts {linked:false} -> call_contacts insert (caller RLS).
read-path: GET /:id/contacts -> call_contacts_current (session, any) excluded from matchSpeaker pool; contacts_select -> call branch linked and newest.
