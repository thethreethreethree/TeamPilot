import { describe, it, expect } from "vitest";
import { safeRelativePath, safeNextPastLogin } from "@/lib/nav/safeRedirect";

describe("safeRelativePath — open-redirect guard for post-auth ?next=", () => {
  it("allows same-origin relative paths (incl. query)", () => {
    expect(safeRelativePath("/extension/connect")).toBe("/extension/connect");
    expect(safeRelativePath("/dashboard")).toBe("/dashboard");
    expect(safeRelativePath("/dashboard/care?tab=x")).toBe("/dashboard/care?tab=x");
    expect(safeRelativePath("/")).toBe("/");
  });

  it("REJECTS protocol-relative and scheme'd targets (the open-redirect vectors)", () => {
    expect(safeRelativePath("//evil.com")).toBeNull(); // protocol-relative
    expect(safeRelativePath("/\\evil.com")).toBeNull(); // backslash → protocol-relative in browsers
    expect(safeRelativePath("https://evil.com")).toBeNull();
    expect(safeRelativePath("http://evil.com")).toBeNull();
    expect(safeRelativePath("javascript:alert(1)")).toBeNull();
  });

  it("REJECTS non-rooted and empty/garbage", () => {
    expect(safeRelativePath("dashboard")).toBeNull(); // no leading slash
    expect(safeRelativePath("")).toBeNull();
    expect(safeRelativePath(null)).toBeNull();
    expect(safeRelativePath(undefined)).toBeNull();
  });

  it("REJECTS a tab, newline or carriage return that the URL parser would drop to make //evil.com (review 2026-12-15)", () => {
    for (const n of ["/\t/evil.com", "/\n/evil.com", "/\r\\evil.com", "/\u0000/evil.com", "/dash\tboard"]) {
      expect(safeRelativePath(n), JSON.stringify(n)).toBeNull();
    }
  });

  it("keeps a same-site path with a query, a hash or a decoded space", () => {
    expect(safeRelativePath("/dashboard/search?q=hello world")).toBe("/dashboard/search?q=hello world");
    expect(safeRelativePath("/extension/connect#done")).toBe("/extension/connect#done");
    expect(safeRelativePath("/%09/evil.com")).toBe("/%09/evil.com"); // still encoded: a path on our own site
  });
});

describe("safeNextPastLogin", () => {
  it("keeps a safe page", () => {
    expect(safeNextPastLogin("/dashboard/sales-coach/recordings?pitch=1")).toBe("/dashboard/sales-coach/recordings?pitch=1");
    expect(safeNextPastLogin("/login-help")).toBe("/login-help");
  });
  it("refuses a login page (loop) and anything unsafe", () => {
    for (const n of ["/login", "/login?next=%2Fx", "/sales-coach/login", "/sales-coach/login#a", "//evil.example", "https://evil.example", null, ""]) {
      expect(safeNextPastLogin(n)).toBeNull();
    }
  });
});
