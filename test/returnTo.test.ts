import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getStudioUrl } from "@/lib/config";
import { loginPathFor, rememberReturn, safeReturn, takeReturn } from "@/lib/returnTo";

describe("return after login", () => {
  beforeEach(() => sessionStorage.clear());

  it("accepts only same-origin paths", () => {
    expect(safeReturn("/studio/apps/team-a/shop?x=1#y")).toBe("/studio/apps/team-a/shop?x=1#y");
    for (const bad of [null, "", "studio", "//evil.example/x", "/\\\\evil.example", "https://evil.example/", "/login?return=/x", "/a\\nb"]) {
      expect(safeReturn(bad)).toBeUndefined();
    }
  });

  it("builds the login path of a page", () => {
    expect(loginPathFor("/app-login?app=c1/ns/shop&state=s")).toBe(`/login?return=${encodeURIComponent("/app-login?app=c1/ns/shop&state=s")}`);
    expect(loginPathFor("/")).toBe("/login");
    expect(loginPathFor("//evil.example")).toBe("/login");
  });

  it("keeps the path across an OAuth round trip, and uses it once", () => {
    rememberReturn(new URLSearchParams("return=/studio"));
    // Back from OpenShift: /login?code=…&state=… has no return.
    rememberReturn(new URLSearchParams("code=abc&state=xyz"));
    expect(takeReturn()).toBe("/studio");
    expect(takeReturn()).toBeUndefined();
  });

  it("a plain visit to /login forgets an old path", () => {
    rememberReturn(new URLSearchParams("return=/studio"));
    rememberReturn(new URLSearchParams(""));
    expect(takeReturn()).toBeUndefined();
  });
});

describe("studio URL", () => {
  afterEach(() => {
    window.CAPP_STUDIO_URL = undefined;
  });

  it("comes from config.js, and an unrendered template means none", () => {
    window.CAPP_STUDIO_URL = "https://studio.example.com/";
    expect(getStudioUrl()).toBe("https://studio.example.com");
    window.CAPP_STUDIO_URL = '{{env "STUDIO_URL"}}';
    expect(getStudioUrl()).toBe(import.meta.env.VITE_STUDIO_URL ?? "");
    window.CAPP_STUDIO_URL = "";
    expect(getStudioUrl()).toBe(import.meta.env.VITE_STUDIO_URL ?? "");
  });
});
