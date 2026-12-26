// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

/**
 * The phone C.A.R.E home follows the deployed version (review round 49): it is outside /dashboard, whose layout mounts
 * VersionWatcher, so a phone left open across an update kept the old bundle and was never offered the reload.
 */
const st = vi.hoisted(() => ({ user: { id: "u1", last_sign_in_at: "2026-12-26T00:00:00Z" } as unknown }));
vi.mock("next/navigation", () => ({ redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: st.user } }) } }) }));
vi.mock("@/components/care/mobile/CareRadialHome", () => ({ CareRadialHome: () => <div>radial home</div> }));
vi.mock("@/components/system/SessionWatch", () => ({ SessionWatch: () => <div>session watch</div> }));
vi.mock("@/components/system/VersionWatcher", () => ({ VersionWatcher: () => <div>version watch</div> }));
vi.mock("@/components/system/TopNotices", () => ({ TopNotices: () => <div>top notices</div> }));
import CareMobilePage from "../page";

afterEach(cleanup);

describe("/care/mobile", () => {
  it("mounts the version watcher beside the session watch, signed in", async () => {
    render(await CareMobilePage());
    expect(screen.getByText("version watch")).toBeTruthy();
    expect(screen.getByText("session watch")).toBeTruthy();
    expect(screen.getByText("radial home")).toBeTruthy();
  });
  it("mounts the outage notice too, which the dashboard layout's copy never reached (review round 55)", async () => {
    render(await CareMobilePage());
    expect(screen.getByText("top notices")).toBeTruthy();
  });
  it("signed out, it goes to sign-in and back here", async () => {
    st.user = null;
    await expect(CareMobilePage()).rejects.toThrow("redirect /login?next=%2Fcare%2Fmobile");
  });
});
