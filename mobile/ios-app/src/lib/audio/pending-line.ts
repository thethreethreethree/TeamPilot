/**
 * The line on the Record screen about recordings still on the phone.
 *
 * WHY IT CHANGED (2026-12-08). It read "35 recordings waiting to be sent", and a tester's note was
 * "send the recordings immediately so they don't have to click 'waiting to be sent'". Sending is
 * automatic, so the line now says that: it describes what the phone is doing, not a job for the rep.
 * When the server has refused the app's sign-in, sending is paused, and the line says so rather than
 * promising a send that is not happening. Pure, so both cases are tested.
 */
export function pendingLine(count: number, paused: boolean): string {
  const noun = count === 1 ? 'recording' : 'recordings';
  return paused
    ? `${count} ${noun} on this phone. Sending is paused; it resumes on its own`
    : `Sending ${count} ${noun} on its own`;
}
