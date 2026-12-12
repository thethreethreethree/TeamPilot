# BUILD - Gong gaps C-DEAL-10 and C-FCST-16: forecast category on the deal board, pipeline coverage on the forecast board

### deal board and forecast board
read-path: listProspects reads forecast_category events (caller's client, chunked by 150 ids, paged); forecast route unchanged.
write-path: none (the category is still set from the deal panel).
