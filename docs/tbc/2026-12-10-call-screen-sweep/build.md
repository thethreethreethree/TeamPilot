# BUILD - Call, sessions and home screens: a changed outcome is never overwritten, and each screen shows what is true

### Call screen
write-path: outcome picked -> onSet(next) -> setLocalOutcome; amount Save/blur -> onSet('sold', parsed) -> setHandedOff; unmount -> only if unsaved && outcome === 'sold'.
read-path: sessions focus -> takeSessionsStale() -> load(); asserted in tests/call-screen-sweep.test.ts.
