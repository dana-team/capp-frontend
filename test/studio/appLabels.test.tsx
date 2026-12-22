// The link between console objects and Studio apps: the app label on an
// object's page, and an app's labelled objects on its page.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioAppLink } from "@/components/studio/StudioAppLink";
import { filterQuery, studioAppFilter, studioAppOf } from "@/lib/studioApp";
import { StudioAppPage } from "@/studio/pages/StudioAppPage";
import { errorResponse, jsonResponse, noAppObjects, publish, routeFetch, shopApp } from "./helpers";
import { renderRoutes } from "./render";
import { signIn } from "./setup";

const NS = "/api/v1/clusters/c1/namespaces/team-a";
const APP = `${NS}/apps/shop`;
const LABEL = "studio.rcs.dana.io/app";

const studio = {
  [`GET ${APP}`]: () => jsonResponse(shopApp),
  [`GET ${APP}/publishes`]: () => jsonResponse({ items: [publish("p0", "live")] }),
  [`GET ${NS}/prerequisites`]: () => jsonResponse({ items: [] }),
};

function appPage() {
  return renderRoutes("/studio/apps/team-a/shop", { "/studio/apps/:namespace/:app": <StudioAppPage /> });
}

function filtersOf(fetch: ReturnType<typeof routeFetch>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [input] of fetch.mock.calls) {
    const url = new URL(String(input), "http://x");
    if (url.pathname.startsWith(NS) && !url.pathname.startsWith(`${NS}/apps`) && !url.pathname.endsWith("prerequisites")) {
      out[url.pathname.slice(NS.length + 1)] = url.searchParams.get("filter");
    }
  }
  return out;
}

describe("app labels", () => {
  beforeEach(() => {
    localStorage.clear();
    signIn("tok-1");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.CAPP_STUDIO_URL = undefined;
  });

  it("reads the app and builds the filter query", () => {
    expect(studioAppOf({ [LABEL]: "shop", other: "x" })).toBe("shop");
    expect(studioAppOf({ [LABEL]: "" })).toBeUndefined();
    expect(studioAppOf(undefined)).toBeUndefined();
    expect(studioAppFilter("shop")).toBe(`labels.${LABEL}=shop`);
    expect(filterQuery(studioAppFilter("shop"))).toBe("?filter=labels.studio.rcs.dana.io%2Fapp%3Dshop");
    expect(filterQuery(["labels.a=1", "labels.b=2"])).toBe("?filter=labels.a%3D1&filter=labels.b%3D2");
    expect(filterQuery(undefined)).toBe("");
  });

  it("an object of an app links to the app's page", () => {
    renderRoutes("/x", { "/x": <StudioAppLink namespace="team-a" labels={{ [LABEL]: "shop" }} /> });
    const link = screen.getByRole("link", { name: /part of studio app shop/i });
    expect(link.getAttribute("href")).toBe("/studio/apps/team-a/shop");
  });

  it("no link without the label, or when Studio is off", () => {
    renderRoutes("/x", { "/x": <StudioAppLink namespace="team-a" labels={{ other: "x" }} /> });
    expect(screen.queryByRole("link")).toBeNull();
    cleanup();
    window.CAPP_STUDIO_URL = "";
    renderRoutes("/x", { "/x": <StudioAppLink namespace="team-a" labels={{ [LABEL]: "shop" }} /> });
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("the app page lists the app's objects by its label filter, each linked", async () => {
    const fetch = routeFetch({
      ...studio,
      "GET /api/v1/cfunc/flavors": () => jsonResponse({ items: ["nodejs"] }),
      "GET /api/v1/clusters/c1/cfunc/functions": () => jsonResponse({ items: [] }),
      [`GET ${NS}/capps`]: () => jsonResponse({ items: [{ name: "shop", createdAt: "2026-12-10T11:00:00Z", labels: { [LABEL]: "shop" } }] }),
      [`GET ${NS}/cfunc/functions`]: () => jsonResponse({ items: [{ name: "shop-report", labels: { [LABEL]: "shop" } }] }),
      [`GET ${NS}/secrets`]: () => jsonResponse({ items: [{ name: "studio-rt-shop", labels: { [LABEL]: "shop" } }] }),
      [`GET ${NS}/configmaps`]: () => jsonResponse({ items: [] }),
    });
    vi.stubGlobal("fetch", fetch);
    appPage();
    const section = await screen.findByRole("region", { name: "Running objects" });
    await within(section).findByRole("link", { name: "shop-report" });
    expect(within(section).getByRole("link", { name: "shop" }).getAttribute("href")).toBe("/capps/team-a/shop");
    expect(within(section).getByRole("link", { name: "shop-report" }).getAttribute("href")).toBe("/functions/team-a/shop-report");
    expect(within(section).getByRole("link", { name: "studio-rt-shop" }).getAttribute("href")).toBe("/secrets/team-a/studio-rt-shop");
    const want = `labels.${LABEL}=shop`;
    expect(filtersOf(fetch)).toEqual({ capps: want, "cfunc/functions": want, secrets: want, configmaps: want });
  });

  it("a backend that ignores the filter: only the app's objects show, by label or studio's names", async () => {
    vi.stubGlobal("fetch", routeFetch({
      ...studio,
      [`GET ${APP}`]: () => jsonResponse({ ...shopApp, functions: ["report"] }),
      "GET /api/v1/cfunc/flavors": () => jsonResponse({ items: ["nodejs"] }),
      "GET /api/v1/clusters/c1/cfunc/functions": () => jsonResponse({ items: [] }),
      [`GET ${NS}/capps`]: () => jsonResponse({ items: [{ name: "shop" }, { name: "billing" }, { name: "cart", labels: { [LABEL]: "cart" } }] }),
      [`GET ${NS}/cfunc/functions`]: () => jsonResponse({ items: [{ name: "shop-report" }, { name: "shop-other" }] }),
      [`GET ${NS}/secrets`]: () => jsonResponse({ items: [{ name: "studio-rt-shop" }, { name: "db-password" }] }),
      [`GET ${NS}/configmaps`]: () => jsonResponse({ items: [{ name: "settings" }, { name: "shop-theme", labels: { [LABEL]: "shop" } }] }),
    }));
    appPage();
    const section = await screen.findByRole("region", { name: "Running objects" });
    await within(section).findByRole("link", { name: "shop-report" });
    const names = within(section).getAllByRole("link").map((l) => l.textContent);
    expect(names.sort()).toEqual(["shop", "shop-report", "shop-theme", "studio-rt-shop"]);
  });

  it("functions are not asked for when the backend has none, and nothing running says so", async () => {
    const fetch = routeFetch({ ...studio, ...noAppObjects() });
    vi.stubGlobal("fetch", fetch);
    appPage();
    await screen.findByText("Nothing is running yet. Publish the app to deploy it.");
    expect(Object.keys(filtersOf(fetch)).sort()).toEqual(["capps", "configmaps", "secrets"]);
  });

  it("a kind that cannot be listed says so, and the others still show", async () => {
    vi.stubGlobal("fetch", routeFetch({
      ...studio,
      ...noAppObjects(),
      [`GET ${NS}/capps`]: () => jsonResponse({ items: [{ name: "shop" }] }),
      [`GET ${NS}/secrets`]: () => errorResponse(403, "FORBIDDEN", "secrets is forbidden"),
    }));
    appPage();
    const section = await screen.findByRole("region", { name: "Running objects" });
    await within(section).findByText(/could not list secrets/i);
    expect(within(section).getByRole("link", { name: "shop" })).toBeTruthy();
  });
});
