# BUILD - Depreciation covers every month of the period the asset was held, so the default year long period books a year

### finance-depreciation-covers-period
read-path: fin_fixed_assets fin_periods fin_depreciation_entries
write-path: fin_post_system_entry and fin_depreciation_entries as before