# BUILD - An admin can move a deal to another rep; its open to-dos, flow steps and visibility follow

### Deal move\nwrite-path: panel -> POST prospects/[pid] {move} -> rss_move_deal (caller's client) -> tasks update + deal_rep_moves insert + deal_splits insert.\nread-path: rss_deal_rep in policies and remote_prospects_current; GET returns moves.
