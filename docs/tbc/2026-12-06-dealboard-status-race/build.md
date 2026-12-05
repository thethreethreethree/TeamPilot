# BUILD - Deal board - a tile or status choice is no longer overwritten by the board's first status report

### Board status sync
write-path: DealBoard useLayoutEffect -> onStatusChange -> RemotePipeline setBoardStatus/setTab.
read-path: tiles read boardStatus (aria-selected).
