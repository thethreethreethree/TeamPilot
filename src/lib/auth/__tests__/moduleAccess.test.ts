import { describe, expect, it } from "vitest";
import {
  moduleForPath,
  moduleHome,
  isPathAllowed,
  redirectForLock,
  lockFromPilotModule,
  moduleGateDecision,
} from "../moduleAccess";

describe("moduleForPath", () => {
  it("maps the sales-coach root + subtree", () => {
    expect(moduleForPath("/dashboard/sales-coach")).toBe("sales_coach");
    expect(moduleForPath("/dashboard/sales-coach/kpi")).toBe("sales_coach");
    expect(moduleForPath("/dashboard/sales-coach/abc/def")).toBe("sales_coach");
  });
  it("maps the care root + subtree", () => {
    expect(moduleForPath("/dashboard/care")).toBe("care");
    expect(moduleForPath("/dashboard/care/conversations")).toBe("care");
  });
  it("maps Meeting Coach into the sales_coach entitlement (Team-Sync go-live 2026-08-23)", () => {
    // Meeting Coach reuses the Sales Coach engine + shell; it's bundled with sales_coach so a sales_coach-locked
    // account isn't redirected away by the 0207 lock. A care-locked account still can't reach it; hub always can.
    expect(moduleForPath("/dashboard/meeting-coach")).toBe("sales_coach");
    expect(moduleForPath("/dashboard/meeting-coach/prep")).toBe("sales_coach");
    expect(moduleForPath("/dashboard/meeting-coach/abc/review")).toBe("sales_coach");
    expect(isPathAllowed("sales_coach", "/dashboard/meeting-coach")).toBe(true); // reachable by sales_coach lock
    expect(isPathAllowed("care", "/dashboard/meeting-coach")).toBe(false); // NOT a care feature
    expect(isPathAllowed(null, "/dashboard/meeting-coach")).toBe(true); // hub always
    expect(moduleForPath("/dashboard/meeting-coach-x")).toBe("elostate"); // lookalike is not the subtree
  });
  it("treats the hub + any other route as elostate", () => {
    expect(moduleForPath("/dashboard")).toBe("elostate");
    expect(moduleForPath("/dashboard/settings")).toBe("elostate");
    expect(moduleForPath("/dashboard/finance")).toBe("elostate");
  });
  it("does NOT mistake a lookalike prefix for the module subtree", () => {
    // /dashboard/sales-coach-x is a different route, not the sales-coach subtree.
    expect(moduleForPath("/dashboard/sales-coach-x")).toBe("elostate");
    expect(moduleForPath("/dashboard/care-team")).toBe("elostate");
  });
});

describe("schedule route entitlement (RQ14 — current behavior locked; change is a founder decision)", () => {
  // The schedule system is positioned as a STANDALONE tool, but its access is currently an "elostate" route:
  // reachable by complete/elostate (null-lock) accounts, and BLOCKED for a single-module pilot by the 0207
  // hard-lock. This asserts that behavior explicitly so a change to it (e.g. making schedule its own module)
  // is a DELIBERATE edit that trips this test, not a silent drift. See BUILD_MANIFEST open-decisions.
  it("schedule is an elostate route — locked pilots are denied, complete accounts allowed", () => {
    expect(moduleForPath("/dashboard/schedule")).toBe("elostate");
    expect(moduleForPath("/dashboard/schedule/grid")).toBe("elostate");
    expect(isPathAllowed("care", "/dashboard/schedule")).toBe(false);
    expect(isPathAllowed("sales_coach", "/dashboard/schedule")).toBe(false);
    expect(isPathAllowed(null, "/dashboard/schedule")).toBe(true);
  });
});

describe("isPathAllowed", () => {
  it("no lock (complete/legacy) → everything allowed", () => {
    expect(isPathAllowed(null, "/dashboard")).toBe(true);
    expect(isPathAllowed(null, "/dashboard/sales-coach")).toBe(true);
    expect(isPathAllowed(null, "/dashboard/care")).toBe(true);
  });
  it("sales_coach lock → only the sales-coach subtree", () => {
    expect(isPathAllowed("sales_coach", "/dashboard/sales-coach")).toBe(true);
    expect(isPathAllowed("sales_coach", "/dashboard/sales-coach/kpi")).toBe(true);
    expect(isPathAllowed("sales_coach", "/dashboard")).toBe(false);
    expect(isPathAllowed("sales_coach", "/dashboard/care")).toBe(false);
    expect(isPathAllowed("sales_coach", "/dashboard/finance")).toBe(false);
  });
  it("care lock → only the care subtree", () => {
    expect(isPathAllowed("care", "/dashboard/care")).toBe(true);
    expect(isPathAllowed("care", "/dashboard/care/growth")).toBe(true);
    expect(isPathAllowed("care", "/dashboard/sales-coach")).toBe(false);
    expect(isPathAllowed("care", "/dashboard")).toBe(false);
  });
});

describe("redirectForLock", () => {
  it("no lock → never redirect", () => {
    expect(redirectForLock(null, "/dashboard/sales-coach")).toBeNull();
    expect(redirectForLock(null, "/dashboard")).toBeNull();
  });
  it("locked account straying → redirect to its module home", () => {
    expect(redirectForLock("sales_coach", "/dashboard")).toBe("/dashboard/sales-coach");
    expect(redirectForLock("sales_coach", "/dashboard/care")).toBe("/dashboard/sales-coach");
    expect(redirectForLock("care", "/dashboard/sales-coach/kpi")).toBe("/dashboard/care");
  });
  it("locked account ON an allowed path → no redirect", () => {
    expect(redirectForLock("sales_coach", "/dashboard/sales-coach/kpi")).toBeNull();
    expect(redirectForLock("care", "/dashboard/care")).toBeNull();
  });
  it("never redirects the module home to itself (no loop)", () => {
    expect(redirectForLock("sales_coach", "/dashboard/sales-coach")).toBeNull();
    expect(redirectForLock("care", "/dashboard/care")).toBeNull();
  });
});

describe("moduleHome + lockFromPilotModule", () => {
  it("moduleHome maps each lock", () => {
    expect(moduleHome("sales_coach")).toBe("/dashboard/sales-coach");
    expect(moduleHome("care")).toBe("/dashboard/care");
  });
  it("lockFromPilotModule: care/sales_coach lock; elostate + unknown → null", () => {
    expect(lockFromPilotModule("care")).toBe("care");
    expect(lockFromPilotModule("sales_coach")).toBe("sales_coach");
    expect(lockFromPilotModule("elostate")).toBeNull();
    expect(lockFromPilotModule(null)).toBeNull();
    expect(lockFromPilotModule("whatever")).toBeNull();
  });
});

describe("moduleGateDecision", () => {
  it("a member always enters (locked or not)", () => {
    expect(moduleGateDecision(true, true)).toBe("enter");
    expect(moduleGateDecision(true, false)).toBe("enter");
  });

  it("REGRESSION: a LOCKED non-member HOLDS, never redirects to the hub", () => {
    // This is the redirect-loop fix. A locked non-member sent to /dashboard is bounced back into the module by
    // the middleware lock → ERR_TOO_MANY_REDIRECTS, bricking a freshly-invited rep. It MUST hold in-module.
    expect(moduleGateDecision(false, true)).toBe("hold");
  });

  it("a non-locked non-member is sent to the hub (no lock, no loop)", () => {
    expect(moduleGateDecision(false, false)).toBe("hub");
  });
});

// The sidebar's "Remote Sales" entry opens /dashboard/remote-sales (REMOTE_SALES_ROOT), classified as Sales Coach territory, so it inherits exactly the
// Sales Coach lock: a care-only account is sent back to C.A.R.E, a sales-only account may open it. If the entry is ever
// moved outside /dashboard/sales-coach, this fails and the lock has to be thought about again.
describe("the Remote Sales entry follows the Sales Coach module lock", () => {
  const remote = new URL("https://x/dashboard/remote-sales/coaching").pathname; // the Remote Sales home (2026-11-22)
  it("is its own path module (so it can be locked alone), inside the Sales Coach entitlement", () => {
    expect(moduleForPath(remote)).toBe("remote_sales");
    expect(moduleForPath("/dashboard/remote-sales")).toBe("remote_sales");
    expect(moduleForPath("/dashboard/remote-sales-x")).toBe("elostate"); // lookalike is not the subtree
  });
  it("a care-only account is redirected home; a sales-only or complete account is not", () => {
    expect(redirectForLock("care", remote)).toBe(moduleHome("care"));
    expect(redirectForLock("sales_coach", remote)).toBeNull();
    expect(redirectForLock(null, remote)).toBeNull();
  });
});

// A Remote-Sales-only account (Moses's revisions, 2026-12-23): confined to Remote Sales, lands there, never sees the hub or
// the door-to-door Sales Coach pages. Each case below fails if the lock is loosened or the landing drifts.
describe("the remote_sales lock", () => {
  it("is a lock a pilot code can grant", () => {
    expect(lockFromPilotModule("remote_sales")).toBe("remote_sales");
    expect(moduleHome("remote_sales")).toBe("/dashboard/remote-sales");
  });
  it("reaches every Remote Sales page", () => {
    for (const p of ["/dashboard/remote-sales", "/dashboard/remote-sales/team", "/dashboard/remote-sales/calls/abc", "/dashboard/remote-sales/people"]) {
      expect(redirectForLock("remote_sales", p)).toBeNull();
    }
  });
  it("is sent back to Remote Sales from the hub, Sales Coach, Meeting Coach and C.A.R.E", () => {
    for (const p of ["/dashboard", "/dashboard/settings", "/dashboard/sales-coach", "/dashboard/sales-coach/doors", "/dashboard/meeting-coach", "/dashboard/care"]) {
      expect(redirectForLock("remote_sales", p)).toBe("/dashboard/remote-sales");
    }
  });
  it("follows a notice's call link through the module router to the Remote Sales call page", () => {
    const id = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    expect(redirectForLock("remote_sales", `/dashboard/sales-coach/${id}`)).toBe(`/dashboard/remote-sales/calls/${id}`);
    // Only a session id is a call; any other Sales Coach page goes home.
    expect(redirectForLock("remote_sales", "/dashboard/sales-coach/settings")).toBe("/dashboard/remote-sales");
    // Other locks are unchanged by the router rule.
    expect(redirectForLock("care", `/dashboard/sales-coach/${id}`)).toBe("/dashboard/care");
    expect(redirectForLock("sales_coach", `/dashboard/sales-coach/${id}`)).toBeNull();
  });
  it("lands the reused Sales Coach links on the same thing in Remote Sales", () => {
    const id = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    // A call's After-Pitch link (MyProgress, a notice) opens the Remote Sales call.
    expect(redirectForLock("remote_sales", `/dashboard/sales-coach/${id}/after-pitch`)).toBe(`/dashboard/remote-sales/calls/${id}`);
    // A cited moment keeps its ?t= on the call; the home fallback drops a query.
    expect(redirectForLock("remote_sales", `/dashboard/sales-coach/${id}`, "?t=42")).toBe(`/dashboard/remote-sales/calls/${id}?t=42`);
    expect(redirectForLock("remote_sales", "/dashboard/sales-coach/doors", "?x=1")).toBe("/dashboard/remote-sales");
    // A dispute notice opens the queue in Coaching; View arena opens the rep's Profile.
    expect(redirectForLock("remote_sales", "/dashboard/sales-coach/coach-assessment")).toBe("/dashboard/remote-sales/coaching");
    expect(redirectForLock("remote_sales", "/dashboard/sales-coach/my-progress/")).toBe("/dashboard/remote-sales/profile");
    // Not a call page under a session: home. Other locks keep their rules.
    expect(redirectForLock("remote_sales", `/dashboard/sales-coach/${id}/roleplay`)).toBe("/dashboard/remote-sales");
    expect(redirectForLock("care", "/dashboard/sales-coach/coach-assessment")).toBe("/dashboard/care");
    expect(redirectForLock("sales_coach", "/dashboard/sales-coach/my-progress")).toBeNull();
  });
  it("a sales_coach lock still reaches Remote Sales; a care lock does not", () => {
    expect(isPathAllowed("sales_coach", "/dashboard/remote-sales/team")).toBe(true);
    expect(isPathAllowed("care", "/dashboard/remote-sales/team")).toBe(false);
  });
});
