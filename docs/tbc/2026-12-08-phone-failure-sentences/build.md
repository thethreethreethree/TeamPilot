# BUILD - The phone says why a read failed instead of printing the error, and back buttons say Back

### Failure sentences
write-path: none (display only); API helpers catch -> humanError(e, '') || undefined, so only a HumanError or a server's own sentence leaves the helper (asserted in tests/error-message.test.ts).
read-path: screens read result.message ?? their fallback (reachError / reachFallback); the comments panel reads reachError(e, online, 'the comments on this call'); the tab group's title 'Back' is read by iOS as the back label (asserted in tests/tabs-back-title.test.ts).
