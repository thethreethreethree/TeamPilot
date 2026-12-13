"use client";

import { ObjectionTracker } from "@/components/remote-sales/ObjectionTracker";

/**
 * Remote Sales → Objections (founder revision 2026-12-13, Coaching mode: "this page is all about objections — what
 * they struggle with the most, which ones they answer very well"). The objection tracker on its own tab: the two
 * cards first, then every objection with the moments it wasn't handled. A rep sees their own calls; a manager their
 * team's. The tracker also stays on Training, where managers already find it.
 */
export default function RemoteSalesObjectionsPage() {
  return <ObjectionTracker />;
}
