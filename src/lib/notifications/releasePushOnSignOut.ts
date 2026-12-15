/**
 * Before signing out, let go of this browser's push subscription (review 2026-12-15). A subscription belongs to the
 * browser, not the account, so after a sign-out on a shared or handed-down computer the previous person's
 * notifications kept arriving there, and the next person who turned notifications on was refused (the server row was
 * still the previous person's).
 *
 * The local unsubscribe is what stops delivery (the push service answers 410 for an unsubscribed endpoint and the
 * sender drops the row); the server delete is the tidy-up, sent first while the session can still authorize it.
 * Best-effort and bounded: a sign-out must never hang or fail on this.
 */
export async function releasePushOnSignOut(timeoutMs = 2500): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
  const work = (async () => {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (!sub) return;
    const endpoint = sub.toJSON().endpoint;
    if (endpoint) {
      await fetch("/api/notifications/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      }).catch(() => undefined);
    }
    await sub.unsubscribe().catch(() => false);
  })().catch(() => undefined);
  await Promise.race([work, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
}
