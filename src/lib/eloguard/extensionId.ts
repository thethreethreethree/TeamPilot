/**
 * The official Eloguard extension id (docs 10, 2026-12-15), derived from the manifest `key`. The connect page hands a
 * session ONLY to this id, always: unlike the C.A.R.E and Sales pins it is not an env value that dev leaves unset,
 * because every Eloguard build carries the same key.
 */
export const ELOGUARD_EXTENSION_ID = "pmkppiinkpicmkogmoconkhoilcgmmgb";
export const ELOGUARD_CONNECT_TYPE = "eloguard-connect";
