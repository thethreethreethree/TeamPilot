# BUILD - The deal board filters by an amount range

### Board amount range
write-path: DealBoard save view -> POST /deal-views {filters incl. amounts} -> deal_board_views insert.
read-path: DealBoard -> filterDeals(minAmount/maxAmount).
