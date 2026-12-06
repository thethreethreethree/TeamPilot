# CHECK - More ready-made agents - lost-deal review, close-date-in-30-days, brief on every call

## Commands

```
agentTemplates.test.ts passes (9 keys, unique; each template passes the route's own TriggerZ/ActionZ schema unchanged; a broken one is refused). DB rule 0392 read by hand: every new trigger/action is allowed. Engage suites 49/49; RemoteEngage agents UI 7/7. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) The template test parses each template with the route's schema, so a template the route would refuse fails the test. The DB rule (0392) is checked by reading, not by a test [INFERRED: route schema and DB rule agree for these kinds].

No findings left open at build time.
