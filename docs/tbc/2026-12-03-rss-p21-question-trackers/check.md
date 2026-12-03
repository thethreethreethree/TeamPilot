# CHECK - Phase 21: question trackers and the similar-tracker warning (F11.2)

## Commands

```
route (4 new) + render (2 new) + trackerSimilarity (4) + smartTrackers (2): 46 in the run; production probe rolled back: question accepted; 2 questions / keyword question / too short refused by keyword_trackers_mode; mode change refused by the guard; view carries mode; db:apply verify:live 35/35.
npm run check → gates the commit
```

## Findings

Similarity first missed question wording ('Did the customer mention ...'): question scaffolding words and plural/past folding added, stopwords applied after folding.

No findings left open at build time.
