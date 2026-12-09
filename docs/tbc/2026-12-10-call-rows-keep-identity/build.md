# BUILD - The call screen's player and outcome keep their state when fresh data arrives

### Row identity
read-path: buildRows -> FlatList keyExtractor={rowKey}; asserted in mobile tests/call-screen-sweep.test.ts (rowKey used; no kind-plus-position key; heading by text; header rows by kind).
write-path: none.
