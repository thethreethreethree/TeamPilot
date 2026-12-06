# BUILD - The deal board's columns can be hidden and shown, and a saved view keeps them

### Board columns
write-path: DealBoard Save view -> POST /deal-views {filters incl. hide} -> deal_board_views insert.
read-path: DealBoard -> visibleColumns(f.hide) -> header and cells.
