# CHECK - Forecast month split - Commit and Best case can say how they fall across the quarter's months

## Commands

```
forecastMonths.test.ts 3/3 (months; add-up both ways per term; prefill by share, closed/unpriced/other-quarter skipped); forecast route test (+1: refused split saves nothing, matching split stored, two months 400); ForecastBoard.months.render 3/3 (fill, mismatch refused with no request, matching sent; no split sends none; detail shows By month). npm run db:apply 0434 then verify:live 36/36; rolled-back probe of the live check. npm run check exit 0 after the record was written.
npm run check → gates the commit
```

## Findings

(1) array_position(months, null) is needed: '0 <= all(months)' is null, not false, for a null element, so a check without it would pass {600,NULL,300}; the probe confirmed it's refused. (2) The prefill is labelled as coming from the deals' close dates and stays editable, so the system suggests and the person decides.

No findings left open at build time.
