# CHECK - An agent triggered by a stage keeps firing after the stage is renamed

## Commands

```
Agents tests 15/15. Mutations caught (5/5, one after adding the fallback case): key compare removed, fallback dropped when the trigger key is missing, keys not passed, deal key never read, deal key discarded. Probe 0450 rolled back; db:apply verify:live 36/36. npm run tbc, then npm run check.
npm run check → gates the commit
```

## Findings

Same class as R14: anything that names a stage. Checked: deals, history, webhooks, conversion, tags, agents. The agent editor still shows the name as written when the agent was saved [INFERRED: low impact, noted].

No findings left open at build time.
