# CHECK - A rep makes one call private

## Commands

```
npm run db:apply -- 0418 → applied; re-run once after the select-policy fix (re-runnable), verified live
probe (rolled back): a manager can't mark, nor as the rep; the rep makes it private and still sees it; a (staged) non-admin manager no longer sees the call, its transcript, its score, or the mark; the service-role set names it for them and not the rep; an admin still sees it; visible again restores; update/delete do nothing
npx vitest run private route, hidePhrases (a private mark goes to the SQL rule), shared route, remote routes → passed
npm run check → gates the commit
```

## Findings

1. The first 0418 select policy called rss_is_company_admin, which authenticated can't execute (0272) — every signed-in read of the marks would have failed. Found by the probe; fixed with admin_roles() (0284's form) and re-applied.
2. Hidden-call messages assumed a company rule — now name both reasons.

No findings left open at build time.
