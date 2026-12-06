# BUILD - Suggest who was on a call from the customer's name

### Speaker to contact
write-path: Yes -> POST /:id/contacts {contactId, linked:true} (unchanged).
read-path: GET /:id/contacts -> call_speaker_names (company, latest customer) -> contactsOfAccount(deal's account) minus linked -> matchSpeaker -> suggested.
