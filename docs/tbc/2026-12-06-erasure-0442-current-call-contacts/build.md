# BUILD - Erasure renames only the contacts still on the erased calls

### Erasure contact scope
write-path: POST /erasure erase -> rss_erase_sessions -> contact_ids from call_contacts_current where linked -> contact_events '(erased on request)'.
read-path: none new.
