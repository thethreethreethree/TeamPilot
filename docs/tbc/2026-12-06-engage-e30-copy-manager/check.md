# CHECK - Flow email steps can CC or BCC the rep's manager

## Commands

```
New tests 13/13; mutations caught: company pin dropped (managerEmail), email-only rule dropped (flows), people-read failure flag dropped (today), missing lookup treated as no manager (today). Live probe 0441 rolled back: email no copy/cc/bcc accepted; call+cc, cc_everyone, null refused 23514; 0 stored flows fail the new check. db:apply verify:live 36/36. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) F26.3 admin reassign: every to-do hangs off a deal and a deal's rep never changes (no ownership transfer exists), so reassigning needs a deal-transfer decision (access, forecasts, splits, agents) — left for the founder. (2) Threading isn't possible through mailto.

No findings left open at build time.
