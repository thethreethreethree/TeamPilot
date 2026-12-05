# BUILD - Folder usage report - a manager downloads the company library's 'played by N teammates' counts

### Folder usage download
write-path: none — a browser download of data the page already shows; nothing stored.
read-path: GET /api/coach/remote/library?scope=company (heardBy for managers) -> usageReady -> folderUsageCsv (toCsv) -> library-usage-<date>.csv.
