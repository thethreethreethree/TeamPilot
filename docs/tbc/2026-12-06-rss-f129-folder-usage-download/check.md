# CHECK - Folder usage report - a manager downloads the company library's 'played by N teammates' counts

## Commands

```
libraryUsageReport.test.ts 4/4 (rows sorted with the screen's count; customer label and notes never in the file; null count refused; '=' cell neutralised). page.usage.render.test.tsx 3/3 (manager on Company downloads, file has no call label; teammate gets no button; null counts give no button). invariant-audit first flagged the page (CSV made outside toCsv) - moved into the helper, 0 violations. npm run check exit 0 (23:30Z): 1142 files, 8005 tests passed.
npm run check → gates the commit
```

## Findings

(1) The invariant audit caught a CSV made in a page file; the fix keeps every CSV byte next to toCsv. (2) Found while closing: the E19 record lacked its write-path line and the pre-commit hook skipped tbc:artifacts - fixed in 3d51e60 (hook now runs all record checks).

No findings left open at build time.
