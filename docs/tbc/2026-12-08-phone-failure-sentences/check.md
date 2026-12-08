# CHECK - The phone says why a read failed instead of printing the error, and back buttons say Back

## Commands

```
mobile: npm test exit 0 (1680 pass, 0 fail; new: tabs-back-title 1, error-message native-exception 1); npx tsc --noEmit -p . exit 0; npx expo lint exit 0. Full npm run check exit 1 on a loaded machine (load average 191 from other VS Code extension hosts): typecheck, lint, every audit, sql:harness and tbc passed (the && chain reached vitest); vitest 1186 passed, 2 timed out at 633 s, 14 workers never started. Those 16 files rerun alone: npx vitest run --maxWorkers=2 exit 0, 16 files, 194 tests passed. Simulator: the comments sentence and the 'Back' label seen on screen after the fix.
npm run check → gates the commit
```

## Findings

[OBSERVED] Home showed 'fetch failed: UnexpectedException: The Internet connection appears to be offline.' [OBSERVED] The call screen showed 'Couldn't load the comments on this call.' with no cause; after the fix it shows the reach-failure sentence. [OBSERVED] Back button read '(tabs)' on Session and Door log; after the fix it reads 'Back' (screenshot). [OBSERVED] Metro started in CI mode does not watch files, which is why an edit did not appear; restarted without it. [OBSERVED] The gear over the header's Share button is the Expo dev-menu button (expo-dev-menu DevMenuFABView), dev builds only.

No findings left open at build time.
