import { describe, it, expect } from "vitest";
import { decideAuthRedirect } from "../routeGuard";

/**
 * Locks the route-protection invariants of the request middleware (the auth
 * gate). A regression here means either unauthenticated users reach protected
 * routes, or authenticated users get bounced to a login form — both are
 * security/UX breaks. These tests also guard the pending middleware→proxy
 * migration (FOUNDER-ACTION-QUEUE 8f): after the rename, the gate must still
 * fire exactly as below.
 */
describe("decideAuthRedirect — auth gate", () => {
  describe("unauthenticated users hitting protected routes → login (preserving next)", () => {
    it("sends /dashboard to /login?next=/dashboard", () => {
      expect(decideAuthRedirect({ hasUser: false, path: "/dashboard" })).toBe(
        "/login?next=%2Fdashboard"
      );
    });

    it("preserves a nested /dashboard/... route as next (deep-link survives the login bounce)", () => {
      expect(decideAuthRedirect({ hasUser: false, path: "/dashboard/care/inbox" })).toBe(
        "/login?next=%2Fdashboard%2Fcare%2Finbox"
      );
    });

    it("sends /onboarding to /login?next=/onboarding", () => {
      expect(decideAuthRedirect({ hasUser: false, path: "/onboarding" })).toBe(
        "/login?next=%2Fonboarding"
      );
    });

    it("preserves nested /onboarding/... as next", () => {
      expect(decideAuthRedirect({ hasUser: false, path: "/onboarding/step-2" })).toBe(
        "/login?next=%2Fonboarding%2Fstep-2"
      );
    });

    it("preserves the deep link's QUERY too, not just the path", () => {
      expect(
        decideAuthRedirect({
          hasUser: false,
          path: "/dashboard/care/conversations",
          search: "?filter=unassigned",
        })
      ).toBe("/login?next=%2Fdashboard%2Fcare%2Fconversations%3Ffilter%3Dunassigned");
    });

    it("bounces Sales-Coach deep-links to the BRANDED login, not /login", () => {
      expect(
        decideAuthRedirect({ hasUser: false, path: "/dashboard/sales-coach" })
      ).toBe("/sales-coach/login");
      expect(
        decideAuthRedirect({ hasUser: false, path: "/dashboard/sales-coach/session/42" })
      ).toBe("/sales-coach/login?next=%2Fdashboard%2Fsales-coach%2Fsession%2F42");
    });

    it("keeps a Sales-Coach deep link's query too (a shared recording link survives sign-in)", () => {
      expect(
        decideAuthRedirect({ hasUser: false, path: "/dashboard/sales-coach/recordings", search: "?pitch=p1" })
      ).toBe("/sales-coach/login?next=%2Fdashboard%2Fsales-coach%2Frecordings%3Fpitch%3Dp1");
    });
  });

  describe("authenticated users hitting login pages → into the app", () => {
    it("sends /login to /dashboard", () => {
      expect(decideAuthRedirect({ hasUser: true, path: "/login" })).toBe("/dashboard");
    });

    it("sends /sales-coach/login to /dashboard/sales-coach", () => {
      expect(decideAuthRedirect({ hasUser: true, path: "/sales-coach/login" })).toBe(
        "/dashboard/sales-coach"
      );
    });

    it("a signed-in visit to a login page with a safe ?next= goes there", () => {
      expect(decideAuthRedirect({ hasUser: true, path: "/login", search: "?next=%2Fdashboard%2Fcare" })).toBe("/dashboard/care");
      expect(
        decideAuthRedirect({ hasUser: true, path: "/sales-coach/login", search: "?next=%2Fdashboard%2Fsales-coach%2Frecordings" })
      ).toBe("/dashboard/sales-coach/recordings");
    });

    it("never to another site, and never to a login page (no loop)", () => {
      expect(decideAuthRedirect({ hasUser: true, path: "/login", search: "?next=https%3A%2F%2Fevil.example" })).toBe("/dashboard");
      expect(decideAuthRedirect({ hasUser: true, path: "/login", search: "?next=%2F%2Fevil.example" })).toBe("/dashboard");
      expect(decideAuthRedirect({ hasUser: true, path: "/login", search: "?next=%2Flogin%3Fnext%3D%252Flogin" })).toBe("/dashboard");
      expect(decideAuthRedirect({ hasUser: true, path: "/sales-coach/login", search: "?next=%2Fsales-coach%2Flogin" })).toBe("/dashboard/sales-coach");
    });
  });

  describe("no redirect (proceed) cases", () => {
    it("lets an authenticated user into /dashboard", () => {
      expect(decideAuthRedirect({ hasUser: true, path: "/dashboard" })).toBeNull();
    });

    it("lets an authenticated user into /dashboard/sales-coach", () => {
      expect(
        decideAuthRedirect({ hasUser: true, path: "/dashboard/sales-coach" })
      ).toBeNull();
    });

    it("lets an authenticated user into /onboarding", () => {
      expect(decideAuthRedirect({ hasUser: true, path: "/onboarding" })).toBeNull();
    });

    it("does NOT bounce an unauthenticated user sitting on /login (would loop)", () => {
      expect(decideAuthRedirect({ hasUser: false, path: "/login" })).toBeNull();
    });

    it("does NOT bounce an unauthenticated user on the branded login page", () => {
      expect(decideAuthRedirect({ hasUser: false, path: "/sales-coach/login" })).toBeNull();
    });
  });

  describe("ordering: protected-check precedes the login-page checks", () => {
    it("an unauthenticated user is redirected out of /dashboard/sales-coach BEFORE any login-page rule", () => {
      // /dashboard/sales-coach is protected AND contains 'sales-coach'; the
      // protected branch must win and route to the branded login.
      expect(
        decideAuthRedirect({ hasUser: false, path: "/dashboard/sales-coach" })
      ).toBe("/sales-coach/login");
    });
  });
});
